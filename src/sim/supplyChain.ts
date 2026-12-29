import {
  CityDistrict,
  Civilization,
  CommodityKind,
  DistrictSupplyStatus,
  MAP_SIZE,
  SpatialSupplyChainReport,
  StructureType,
  SupplyProblem,
  SupplyProblemCause,
  Tile,
  WorldContext,
} from '../types.ts';
import { getMultiTileSize, getStructureZoneCategory, isMultiTile } from './constants.ts';
import { isRoadPassable } from './maritime.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { getBusinessTileCommodities } from './businessEcosystem.ts';
import {
  areBuildingsDirectlyAdjacent,
  DIAG_BITS,
  DIR_X,
  DIR_Y,
  F_DECK_HWY,
  F_DRIVE,
  F_JAM,
  F_OWNER_OK,
  F_RAMP,
  FreightNetwork,
  getDeckOneWayDir,
  isJammedFreightArterial,
  isStage1ExtractorOrPort,
  isStage2Processor,
  isStage3Commercial,
  JAMMED_STEP_COST,
  LAYER_COUNT,
  newFreightNetworkBuffers,
  nextStamp,
  ONEWAY_VECS,
  stampBuffers,
  TRUCK_BAN_COST,
  type SupplyChainScanHints,
} from './freightNetwork.ts';

export {
  isJammedFreightArterial,
  isStage1ExtractorOrPort,
  isStage2LogisticsBuffer,
  isStage2Processor,
  isStage2TrueProcessor,
  isStage3Commercial,
} from './freightNetwork.ts';
export type { SupplyChainScanHints } from './freightNetwork.ts';

const MAX_TILES = MAP_SIZE * MAP_SIZE;
const ROAD_LAYER_COUNT = 2; // 0 = Surface Road/Street, 1 = Elevated Highway Deck
const MAX_NODES = MAX_TILES * LAYER_COUNT;
const MAX_ROAD_NODES = MAX_TILES * ROAD_LAYER_COUNT;

const INF_COST = 1e9;
const JAMMED_THRESHOLD = 900;

// Reusable module-level typed arrays (zero per-tick GC allocations)
const ROAD_DIST_BUF = new Float64Array(MAX_ROAD_NODES);
const ROAD_STAMP_BUF = new Uint32Array(MAX_ROAD_NODES);
const MULTI_DIST_BUF = new Float64Array(MAX_NODES);
const MULTI_STAMP_BUF = new Uint32Array(MAX_NODES);
const BYPASS_DIST_BUF = new Float64Array(MAX_NODES);
const BYPASS_STAMP_BUF = new Uint32Array(MAX_NODES);
const RAW_DIST_BUF = new Float64Array(MAX_NODES);
const RAW_STAMP_BUF = new Uint32Array(MAX_NODES);
const ACTIVE_RAIL_BUF = new Uint8Array(MAX_TILES);
const RAIL_COMP_STAMP_BUF = new Uint32Array(MAX_TILES * 2); // per (tile, rail level)
const RAIL_BFS_QUEUE_BUF = new Int32Array(MAX_TILES * 2);
const WATER_ANCHOR_BUF = new Uint8Array(MAX_TILES);
const HEAP_NODE_BUF = new Int32Array(MAX_NODES);
const HEAP_COST_BUF = new Float64Array(MAX_NODES);
const FLAG_BUF = new Uint8Array(MAX_TILES);
const FLAG_STAMP_BUF = new Uint32Array(MAX_TILES);
const LAST_MILE_STAMP_BUF = new Uint32Array(MAX_TILES);

stampBuffers.push(
  ROAD_STAMP_BUF,
  MULTI_STAMP_BUF,
  BYPASS_STAMP_BUF,
  RAW_STAMP_BUF,
  RAIL_COMP_STAMP_BUF,
  FLAG_STAMP_BUF,
  LAST_MILE_STAMP_BUF
);
let supplyBuffersInUse = false;

class FreightMinHeap {
  private len = 0;
  private nodes: Int32Array;
  private costs: Float64Array;
  public lastPoppedCost = 0;

  constructor(nodes: Int32Array, costs: Float64Array) {
    this.nodes = nodes;
    this.costs = costs;
  }

  public reset(): void {
    this.len = 0;
    this.lastPoppedCost = 0;
  }

  public get size(): number {
    return this.len;
  }

  public push(node: number, cost: number): void {
    if (this.len >= this.nodes.length) {
      const nextNodes = new Int32Array(this.nodes.length * 2);
      const nextCosts = new Float64Array(this.costs.length * 2);
      nextNodes.set(this.nodes);
      nextCosts.set(this.costs);
      this.nodes = nextNodes;
      this.costs = nextCosts;
    }
    let i = this.len++;
    this.nodes[i] = node;
    this.costs[i] = cost;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.costs[p] <= this.costs[i]) break;
      const tn = this.nodes[p];
      const tc = this.costs[p];
      this.nodes[p] = this.nodes[i];
      this.costs[p] = this.costs[i];
      this.nodes[i] = tn;
      this.costs[i] = tc;
      i = p;
    }
  }

  public pop(): number {
    const top = this.nodes[0];
    this.lastPoppedCost = this.costs[0];
    const n = --this.len;
    if (n > 0) {
      this.nodes[0] = this.nodes[n];
      this.costs[0] = this.costs[n];
      let i = 0;
      while (true) {
        const l = (i << 1) + 1;
        const r = l + 1;
        let smallest = i;
        if (l < n && this.costs[l] < this.costs[smallest]) smallest = l;
        if (r < n && this.costs[r] < this.costs[smallest]) smallest = r;
        if (smallest === i) break;
        const tn = this.nodes[i];
        const tc = this.costs[i];
        this.nodes[i] = this.nodes[smallest];
        this.costs[i] = this.costs[smallest];
        this.nodes[smallest] = tn;
        this.costs[smallest] = tc;
        i = smallest;
      }
    }
    return top;
  }
}

const SHARED_HEAP = new FreightMinHeap(HEAP_NODE_BUF, HEAP_COST_BUF);

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function isSupplyChainStructure(st: StructureType): boolean {
  return (
    isStage1ExtractorOrPort(st) ||
    isStage2Processor(st) ||
    isStage3Commercial(st) ||
    getStructureZoneCategory(st) === 'commercial' ||
    getStructureZoneCategory(st) === 'mixed' ||
    getStructureZoneCategory(st) === 'industrial'
  );
}

export function getTileCommodityKinds(
  t: Pick<Tile, 'structure' | 'resourceNode' | 'blockaded'> & { resourceAmount?: number }
): CommodityKind[] {
  return getBusinessTileCommodities(t);
}

function relaxNode(
  dist: Float64Array,
  stamp: Uint32Array,
  st: number,
  heap: FreightMinHeap,
  node: number,
  cost: number
): void {
  const prev = stamp[node] === st ? dist[node] : INF_COST;
  if (cost + 1e-6 < prev) {
    stamp[node] = st;
    dist[node] = cost;
    heap.push(node, cost);
  }
}

// Why a commercial building stocked out (per-building code, 0 = not stocked out). Mapped to SupplyProblemCause.
const CAUSE_NONE = 0;
const CAUSE_NO_SUPPLIERS = 1;
const CAUSE_NO_ROAD_LINK = 2;
const CAUSE_JAMMED_ROAD = 3;
const CAUSE_BLOCKADED_PORT = 4;
const CAUSE_CUT_OFF = 5;
const CAUSE_BY_CODE: readonly (SupplyProblemCause | undefined)[] = [
  undefined,
  'no_suppliers',
  'no_road_link',
  'jammed_road',
  'blockaded_port',
  'cut_off',
];
/** Problems listed in the report, worst first. */
export const MAX_SUPPLY_PROBLEMS = 6;
/** A jammed street within this many tiles of a starved shop is named as its bottleneck. */
const JAM_SEARCH_RADIUS = 6;
/** Shops outside any district are grouped when they are within this many tiles of a group's first shop. */
const PROBLEM_CELL = 8;

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Concrete things to build for a cause, best first. Names match the toolbar labels (STRUCTURE_DEFS). */
export function supplyFixesFor(cause: SupplyProblemCause, hasHub = false): string[] {
  switch (cause) {
    case 'no_suppliers':
      return [
        'Build a Granary Farm, Lumber Mill, Stone & Ore Mine, Heavy Manufactory, or Cargo Seaport/Quay with Port Imports',
        'Lay a Road up to the shop so deliveries can reach it',
      ];
    case 'no_road_link':
      return [
        'Build a Road (or Railroad Track / Navigable Canal) touching the shop and join it to your street network',
        'Make sure that street leads to a Heavy Manufactory, Logistics Hub, Granary Farm, Cargo Quay, or Deepwater Cargo Seaport',
      ];
    case 'jammed_road': {
      const fixes = [
        'Widen the jammed street or add a parallel Road so trucks can go around it',
        'Add a Railroad Track, Freight Rail Depot, or Navigable Canal from the factory so freight skips the street',
      ];
      const wh = 'Build a Supply Warehouse, Logistics Hub, or Freight Rail Depot near the shop to buffer peak-hour traffic';
      if (hasHub) fixes.push(wh);
      else fixes.unshift(wh);
      return fixes;
    }
    case 'blockaded_port':
      return [
        'Break the blockade around the port (clear the enemy ships or units)',
        'Build an inland Heavy Manufactory or Granary Farm joined by Road so shops do not depend on the port',
      ];
    case 'cut_off':
      return [
        'Join the shop\'s street to the road network that reaches your Farms and Factories (look for a gap, missing bridge or one-way street)',
        'Add a Railroad Track or Navigable Canal between the factory and the shop district',
        'Build a Supply Warehouse or Heavy Manufactory close to the shop',
      ];
    case 'raw_cut_off':
      return [
        'Connect the Factory to your Granary Farms, Lumber Mills or Mines with a Road',
        'Add a Railroad Track or Navigable Canal between the extractors and the factory',
        'Widen any jammed street on that route',
      ];
  }
}

/** `cause` / `fix` for a district card (spread into the status; absent when the district is fine). */
function districtCauseFields(
  supplyCrisesOn: boolean,
  stockout: boolean,
  causeCode: number,
  rawBlocked: boolean,
  hasHub: boolean
): { cause?: SupplyProblemCause; fix?: string } {
  if (!supplyCrisesOn) return {};
  const cause = stockout || causeCode === CAUSE_BLOCKADED_PORT ? CAUSE_BY_CODE[causeCode] : undefined;
  const c = cause ?? (rawBlocked ? 'raw_cut_off' : undefined);
  if (!c) return {};
  return { cause: c, fix: supplyFixesFor(c, hasHub)[0] };
}

interface ProblemGroup {
  cause: SupplyProblemCause;
  count: number;
  /** First building of the group (fixed, so groups do not drift). */
  anchor: Tile;
  worst: Tile;
  worstScore: number;
  districtId: number | null;
  critical: boolean;
}

/**
 * Buffers and per-call state for {@link evaluateSpatialSupplyChain}. One module instance is reused across calls; a
 * nested (re-entrant) call gets its own. Holding the state on an object keeps the hot Dijkstra loops free of
 * per-call closures and the per-call arrays reusable.
 */
class SupplyChainScratch extends FreightNetwork {
  readonly roadDist: Float64Array;
  readonly roadStamp: Uint32Array;
  readonly multiDist: Float64Array;
  readonly multiStamp: Uint32Array;
  readonly bypassDist: Float64Array;
  readonly bypassStamp: Uint32Array;
  readonly rawDist: Float64Array;
  readonly rawStamp: Uint32Array;
  readonly heap: FreightMinHeap;

  // Reused per-call lists (cleared at the start of each call)
  readonly allProcessors: Tile[] = [];
  readonly primaryProducers: Tile[] = [];
  readonly activeBufferHubs: Tile[] = [];
  readonly fullSupplySeeds: Tile[] = [];
  readonly bypassHubSeeds: Tile[] = [];
  readonly comRoads: number[] = [];
  readonly comRail: number[] = [];
  readonly comWater: number[] = [];
  readonly comStockout: boolean[] = [];
  readonly comBottleneck: boolean[] = [];
  readonly comBypassed: boolean[] = [];
  readonly comAccessScore: number[] = [];
  /** Per commercial: why it stocked out (CAUSE_* code), 0 when it did not. */
  readonly comCause: number[] = [];
  readonly processorRawBlocked = new Set<Tile>();
  /** Processors with no route at all to raw materials (the rest of `processorRawBlocked` only has a jammed one). */
  readonly processorRawCut = new Set<Tile>();

  constructor(shared: boolean, totalTiles: number) {
    super(
      shared
        ? {
            activeRail: ACTIVE_RAIL_BUF,
            railCompStamp: RAIL_COMP_STAMP_BUF,
            railQueue: RAIL_BFS_QUEUE_BUF,
            waterAnchor: WATER_ANCHOR_BUF,
            flags: FLAG_BUF,
            flagStamp: FLAG_STAMP_BUF,
            lastMileStamp: LAST_MILE_STAMP_BUF,
          }
        : newFreightNetworkBuffers(totalTiles)
    );
    if (shared) {
      this.roadDist = ROAD_DIST_BUF;
      this.roadStamp = ROAD_STAMP_BUF;
      this.multiDist = MULTI_DIST_BUF;
      this.multiStamp = MULTI_STAMP_BUF;
      this.bypassDist = BYPASS_DIST_BUF;
      this.bypassStamp = BYPASS_STAMP_BUF;
      this.rawDist = RAW_DIST_BUF;
      this.rawStamp = RAW_STAMP_BUF;
      this.heap = SHARED_HEAP;
    } else {
      const nodes = totalTiles * LAYER_COUNT;
      const roadNodes = totalTiles * ROAD_LAYER_COUNT;
      this.roadDist = new Float64Array(roadNodes);
      this.roadStamp = new Uint32Array(roadNodes);
      this.multiDist = new Float64Array(nodes);
      this.multiStamp = new Uint32Array(nodes);
      this.bypassDist = new Float64Array(nodes);
      this.bypassStamp = new Uint32Array(nodes);
      this.rawDist = new Float64Array(nodes);
      this.rawStamp = new Uint32Array(nodes);
      this.heap = new FreightMinHeap(new Int32Array(nodes), new Float64Array(nodes));
    }
  }

  /** Relaxes rail tile `idx` on every level that is part of an active freight line. */
  relaxRailLevels(distArr: Float64Array, stampArr: Uint32Array, st: number, idx: number, cost: number): void {
    const active = this.activeRail[idx];
    if ((active & 1) !== 0) relaxNode(distArr, stampArr, st, this.heap, this.totalTiles + idx, cost);
    if ((active & 2) !== 0) relaxNode(distArr, stampArr, st, this.heap, this.totalTiles * 4 + idx, cost);
  }

  /**
   * 3-layer multi-modal Dijkstra from a list of seed buildings. Returns the stamp that marks this run's entries in
   * `distArr`. With `stopAtCost` finite, the search stops once the cheapest open entry costs at least that much:
   * every node whose final cost is below `stopAtCost` then has exactly the value a full run would give it, so only
   * use it when the caller compares costs against `stopAtCost` and nothing else.
   */
  runMultiModalDijkstra(seeds: Tile[], distArr: Float64Array, stampArr: Uint32Array, stopAtCost = Infinity): number {
    const st = nextStamp(stampArr);
    const { totalTiles, heap, scratchRoads, scratchRail, scratchWater, stepNodes, stepCosts } = this;
    const enableMaritime = this.enableMaritimeBargeLayer;
    heap.reset();
    const layer2Off = totalTiles * 2;
    const layer3Off = totalTiles * 3;

    for (let si = 0; si < seeds.length; si++) {
      const b = seeds[si];
      this.collectBuildingRoadAccessIndices(b, scratchRoads);
      for (let ri = 0; ri < scratchRoads.length; ri++) {
        const rIdx = scratchRoads[ri];
        const rf = this.flags[rIdx];
        const stepCost = (rf & F_JAM) !== 0 ? JAMMED_STEP_COST : 1;
        relaxNode(distArr, stampArr, st, heap, rIdx, stepCost);
        if ((rf & F_RAMP) !== 0) {
          relaxNode(distArr, stampArr, st, heap, layer3Off + rIdx, stepCost);
        }
      }
      this.collectBuildingLayerAnchors(b, scratchRail, scratchWater);
      for (let i = 0; i < scratchRail.length; i++) {
        this.relaxRailLevels(distArr, stampArr, st, scratchRail[i], 1);
      }
      if (enableMaritime) {
        for (let i = 0; i < scratchWater.length; i++) {
          relaxNode(distArr, stampArr, st, heap, layer2Off + scratchWater[i], 1);
        }
      }
    }

    while (heap.size > 0) {
      const curNode = heap.pop();
      if (heap.lastPoppedCost >= stopAtCost) break;
      const curCost = distArr[curNode];
      if (heap.lastPoppedCost > curCost + 1e-5) continue;
      this.collectSteps(curNode, false);
      for (let i = 0; i < this.stepCount; i++) {
        relaxNode(distArr, stampArr, st, heap, stepNodes[i], curCost + stepCosts[i]);
      }
    }

    return st;
  }

  /**
   * Best cost to building `target` on a computed 3-layer Dijkstra result. `roads`, `rail` and `water` are the
   * target's road-access and layer-anchor indices (`roads` is ignored when `allowLayer0` is false).
   */
  queryMultiCostWithAccess(
    target: Tile,
    seeds: Tile[],
    distArr: Float64Array,
    stampArr: Uint32Array,
    st: number,
    allowLayer0: boolean,
    roads: number[],
    rail: number[],
    water: number[]
  ): number {
    for (let i = 0; i < seeds.length; i++) {
      if (seeds[i] === target) return 0;
      if (allowLayer0 && areBuildingsDirectlyAdjacent(seeds[i], target)) return 1;
    }
    let best = INF_COST;
    if (allowLayer0) {
      for (let i = 0; i < roads.length; i++) {
        const idx = roads[i];
        if (stampArr[idx] === st && distArr[idx] < best) {
          best = distArr[idx];
        }
      }
    }
    const layer1Off = this.totalTiles;
    const layer2Off = this.totalTiles * 2;
    const layer4Off = this.totalTiles * 4;
    for (let i = 0; i < rail.length; i++) {
      const node = layer1Off + rail[i];
      if (stampArr[node] === st && distArr[node] < best) {
        best = distArr[node];
      }
      const deckNode = layer4Off + rail[i];
      if (stampArr[deckNode] === st && distArr[deckNode] < best) {
        best = distArr[deckNode];
      }
    }
    for (let i = 0; i < water.length; i++) {
      const node = layer2Off + water[i];
      if (stampArr[node] === st && distArr[node] < best) {
        best = distArr[node];
      }
    }
    return best;
  }

  queryMultiCostToBuilding(
    target: Tile,
    seeds: Tile[],
    distArr: Float64Array,
    stampArr: Uint32Array,
    st: number
  ): number {
    for (let i = 0; i < seeds.length; i++) {
      if (seeds[i] === target) return 0;
      if (areBuildingsDirectlyAdjacent(seeds[i], target)) return 1;
    }
    this.collectBuildingRoadAccessIndices(target, this.scratchRoads);
    this.collectBuildingLayerAnchors(target, this.scratchRail, this.scratchWater);
    return this.queryMultiCostWithAccess(
      target,
      EMPTY_TILES,
      distArr,
      stampArr,
      st,
      true,
      this.scratchRoads,
      this.scratchRail,
      this.scratchWater
    );
  }

  /** Road-only Dijkstra (Surface Layer 0 + Elevated Highway Deck via ramps; no rail, no canals, no warehouse buffering). */
  runRoadOnlyDijkstra(seeds: Tile[]): number {
    const { roadDist, roadStamp, tiles, w, h, totalTiles, heap, scratchRoads } = this;
    const st = nextStamp(roadStamp);
    heap.reset();
    const deckOff = totalTiles;

    for (let si = 0; si < seeds.length; si++) {
      this.collectBuildingRoadAccessIndices(seeds[si], scratchRoads);
      for (let ri = 0; ri < scratchRoads.length; ri++) {
        const rIdx = scratchRoads[ri];
        const rf = this.flags[rIdx];
        const stepCost = (rf & F_JAM) !== 0 ? JAMMED_STEP_COST : 1;
        relaxNode(roadDist, roadStamp, st, heap, rIdx, stepCost);
        if ((rf & F_RAMP) !== 0) {
          relaxNode(roadDist, roadStamp, st, heap, deckOff + rIdx, stepCost);
        }
      }
    }

    while (heap.size > 0) {
      const curNode = heap.pop();
      const curCost = roadDist[curNode];
      if (heap.lastPoppedCost > curCost + 1e-5) continue;
      const isDeck = curNode >= deckOff;
      const baseIdx = isDeck ? curNode - deckOff : curNode;
      const cy = (baseIdx / w) | 0;
      const cx = baseIdx - cy * w;
      const ct = tiles[cy][cx];
      const ctFlags = this.fl(baseIdx, ct);
      if ((ctFlags & F_RAMP) !== 0) {
        relaxNode(roadDist, roadStamp, st, heap, isDeck ? baseIdx : deckOff + baseIdx, curCost);
      }
      const ctDiag = ct.diagEdges ?? 0;
      const dirLim = ctDiag === 0 ? 4 : 8;
      const oneWayDir = isDeck
        ? getDeckOneWayDir(ct)
        : ct.roadStyle === 'one_way'
          ? ct.roadDir
          : undefined;
      let backX = 2;
      let backY = 2;
      if (oneWayDir !== undefined) {
        const vec = ONEWAY_VECS[oneWayDir];
        backX = -vec[0];
        backY = -vec[1];
      }
      const reqBit = isDeck ? F_DECK_HWY : F_DRIVE;
      const layerOff = isDeck ? deckOff : 0;
      for (let d = 0; d < dirLim; d++) {
        if (d >= 4 && (ctDiag & DIAG_BITS[d]) === 0) continue;
        const dx = DIR_X[d];
        const dy = DIR_Y[d];
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nIdx = ny * w + nx;
        const nt = tiles[ny][nx];
        const nf = this.fl(nIdx, nt);
        if ((nf & F_OWNER_OK) === 0 || (nf & reqBit) === 0) continue;
        if (dx === backX && dy === backY) continue;
        const stepCost =
          ((nf & F_JAM) !== 0 ? JAMMED_STEP_COST : 1) +
          (!isDeck && this.isThroughTruckBanned(nIdx, nt) ? TRUCK_BAN_COST : 0);
        relaxNode(roadDist, roadStamp, st, heap, layerOff + nIdx, curCost + stepCost);
      }
    }
    return st;
  }

  queryRoadOnlyCostWithAccess(target: Tile, seeds: Tile[], st: number, roads: number[]): number {
    for (let i = 0; i < seeds.length; i++) {
      if (seeds[i] === target) return 0;
      if (areBuildingsDirectlyAdjacent(seeds[i], target)) return 1;
    }
    let best = INF_COST;
    const { roadStamp, roadDist } = this;
    for (let i = 0; i < roads.length; i++) {
      const idx = roads[i];
      if (roadStamp[idx] === st && roadDist[idx] < best) {
        best = roadDist[idx];
      }
    }
    return best;
  }

  /** Drops tile references so a reused scratch does not keep an old world alive. */
  releaseTiles(): void {
    this.tiles = [];
    this.extractors.length = 0;
    this.blockadedPorts.length = 0;
    this.trueProcessors.length = 0;
    this.bufferHubs.length = 0;
    this.commercials.length = 0;
    this.allOwnedIndustrials.length = 0;
    this.allProcessors.length = 0;
    this.primaryProducers.length = 0;
    this.activeBufferHubs.length = 0;
    this.fullSupplySeeds.length = 0;
    this.bypassHubSeeds.length = 0;
    this.processorRawBlocked.clear();
    this.processorRawCut.clear();
  }

  evaluate(
    ctx: Pick<WorldContext, 'tiles' | 'districts' | 'crisisSettings'>,
    civ: Pick<Civilization, 'id' | 'era' | 'population'>,
    scanHints: SupplyChainScanHints | undefined
  ): ConnectedSupplyReport {
    const civId = civ.id;
    // Supply-chain crises switched off: nothing stocks out and the civ-wide multiplier never drops below 1.
    const supplyCrisesOn = isCrisisEnabled(ctx, 'supplyChain');
    this.prepare(ctx.tiles, civId, scanHints, true, ctx.districts);
    this.allProcessors.length = 0;
    this.primaryProducers.length = 0;
    this.activeBufferHubs.length = 0;
    this.fullSupplySeeds.length = 0;
    this.bypassHubSeeds.length = 0;
    this.comStockout.length = 0;
    this.comBottleneck.length = 0;
    this.comBypassed.length = 0;
    this.comAccessScore.length = 0;
    this.comCause.length = 0;
    this.processorRawBlocked.clear();
    this.processorRawCut.clear();
    const { tiles } = this;
    const {
      extractors,
      blockadedPorts,
      trueProcessors,
      bufferHubs,
      commercials,
      allOwnedIndustrials,
    } = this;

    const extractorCount = extractors.length;
    const processorCount = trueProcessors.length + bufferHubs.length;
    const warehouseAndDepotCount = bufferHubs.length;

    // Stage 1 -> Stage 2 reachability (`rawToFactoryReachPct`). The raw-material search only feeds the processor
    // queries, so it runs only when there are both extractors and processors.
    const allProcessors = this.allProcessors;
    for (let i = 0; i < trueProcessors.length; i++) allProcessors.push(trueProcessors[i]);
    for (let i = 0; i < bufferHubs.length; i++) allProcessors.push(bufferHubs[i]);
    const processorRawBlocked = this.processorRawBlocked;
    let rawToFactoryReachPct = 100;
    if (allProcessors.length === 0) {
      rawToFactoryReachPct = extractors.length === 0 && blockadedPorts.length > 0 ? 0 : 100;
    } else if (extractors.length === 0) {
      rawToFactoryReachPct = blockadedPorts.length > 0 ? 0 : 100;
    } else {
      const rawStampId = this.runMultiModalDijkstra(extractors, this.rawDist, this.rawStamp);
      let rawScoreSum = 0;
      for (let i = 0; i < allProcessors.length; i++) {
        const proc = allProcessors[i];
        const c = this.queryMultiCostToBuilding(proc, extractors, this.rawDist, this.rawStamp, rawStampId);
        if (c < JAMMED_THRESHOLD) {
          rawScoreSum += 1.0;
        } else if (c < INF_COST) {
          rawScoreSum += 0.35;
          processorRawBlocked.add(proc);
        } else {
          processorRawBlocked.add(proc);
          this.processorRawCut.add(proc);
        }
      }
      rawToFactoryReachPct = clamp(Math.round((rawScoreSum / allProcessors.length) * 100), 0, 100);
    }

    // Determine active primary/manufacturing producers vs validated logistics buffers
    const primaryProducers = this.primaryProducers;
    for (let i = 0; i < extractors.length; i++) primaryProducers.push(extractors[i]);
    for (let i = 0; i < trueProcessors.length; i++) primaryProducers.push(trueProcessors[i]);

    // A Warehouse / Freight Depot buffers peak-hour road congestion for its local neighborhood
    // only when it has physical supply connectivity (< INF_COST, off-peak restocking) to at least one
    // primary producer or un-blockaded port (unless the city has 0 producers/ports total).
    const activeBufferHubs = this.activeBufferHubs;
    let multiProducersStamp = 0;
    if (primaryProducers.length > 0) {
      if (bufferHubs.length > 0) {
        multiProducersStamp = this.runMultiModalDijkstra(primaryProducers, this.multiDist, this.multiStamp);
        for (let i = 0; i < bufferHubs.length; i++) {
          const hub = bufferHubs[i];
          const c = this.queryMultiCostToBuilding(
            hub,
            primaryProducers,
            this.multiDist,
            this.multiStamp,
            multiProducersStamp
          );
          if (c < INF_COST) {
            activeBufferHubs.push(hub);
          }
        }
      }
    } else if (blockadedPorts.length === 0) {
      for (let i = 0; i < bufferHubs.length; i++) activeBufferHubs.push(bufferHubs[i]);
    }

    // Only connected warehouses and depots add the civ-wide bonus. With no producer or port at all there is nothing
    // to be linked to (every hub stays "active" above), so there a hub counts when it is on a road, rail or canal.
    let connectedHubCount = activeBufferHubs.length;
    if (primaryProducers.length === 0) {
      connectedHubCount = 0;
      for (let i = 0; i < activeBufferHubs.length; i++) {
        this.collectBuildingRoadAccessIndices(activeBufferHubs[i], this.scratchRoads);
        this.collectBuildingLayerAnchors(activeBufferHubs[i], this.scratchRail, this.scratchWater);
        if (this.scratchRoads.length + this.scratchRail.length + this.scratchWater.length > 0) connectedHubCount++;
      }
    }
    const hasActiveCanalNetwork = this.canalTileCount > 0;
    const activeLogisticsUnits =
      connectedHubCount + this.activeSeaportHubCount + (hasActiveCanalNetwork ? 1 : 0);
    const logisticsHubBonusPct = Math.min(18, activeLogisticsUnits * 6);

    const fullSupplySeeds = this.fullSupplySeeds;
    for (let i = 0; i < primaryProducers.length; i++) fullSupplySeeds.push(primaryProducers[i]);
    for (let i = 0; i < activeBufferHubs.length; i++) fullSupplySeeds.push(activeBufferHubs[i]);

    // Evaluate Stage 3 Commercial & Retail Consumers
    const hasAnyConfiguredSuppliers = fullSupplySeeds.length > 0 || blockadedPorts.length > 0;
    let stockoutBuildingCount = 0;
    let retailReachScoreSum = 0;

    // The road-only, full multi-modal and bypass-hub searches only feed the commercial queries below, so they run
    // lazily: the full search before the first query, the other two only when a query actually needs them.
    const roadSeedList = primaryProducers.length > 0 ? primaryProducers : activeBufferHubs;
    let roadProducersStamp = -1;
    let fullMultiStamp = -1;
    let bypassStampId = -1;
    const bypassHubSeeds = this.bypassHubSeeds;
    const { comRoads, comRail, comWater, comStockout, comBottleneck, comBypassed, comAccessScore, comCause } = this;

    for (let i = 0; i < commercials.length; i++) {
      const com = commercials[i];
      const wasStockout = Boolean(com.stockout);
      this.collectBuildingRoadAccessIndices(com, comRoads);
      this.collectBuildingLayerAnchors(com, comRail, comWater);
      const hasLocalTransportLink =
        Boolean(com.roadConnected) || comRoads.length > 0 || comRail.length > 0 || comWater.length > 0;

      let stockout = false;
      let bottleneckBlocked = false;
      let railOrPortBypassed = false;
      let accessScore = 100;
      let cause = CAUSE_NONE;

      if (!hasAnyConfiguredSuppliers) {
        // Starter/small town before farms/factories/ports are built: only isolated lots without transport stock out
        let allLocalRoadsJammed = comRoads.length > 0 && comRail.length === 0 && comWater.length === 0;
        for (let ri = 0; allLocalRoadsJammed && ri < comRoads.length; ri++) {
          if ((this.flags[comRoads[ri]] & F_JAM) === 0) allLocalRoadsJammed = false;
        }
        if (!hasLocalTransportLink) {
          stockout = true;
          accessScore = 15;
          cause = CAUSE_NO_SUPPLIERS;
        } else if (allLocalRoadsJammed) {
          stockout = true;
          bottleneckBlocked = true;
          accessScore = 30;
          cause = CAUSE_JAMMED_ROAD;
        } else {
          stockout = false;
          railOrPortBypassed = comRail.length > 0 || comWater.length > 0;
          accessScore = 100 + (railOrPortBypassed ? 8 : 0);
        }
      } else if (fullSupplySeeds.length === 0 && blockadedPorts.length > 0) {
        // Sole supplying seaport(s) are blockaded with no inland extractors/factories!
        stockout = true;
        bottleneckBlocked = false;
        accessScore = 10;
        cause = CAUSE_BLOCKADED_PORT;
      } else {
        if (fullMultiStamp < 0) {
          // With no active hub the full seed list is the producer list, so a producer search already run is reused.
          fullMultiStamp =
            multiProducersStamp > 0 && activeBufferHubs.length === 0
              ? multiProducersStamp
              : this.runMultiModalDijkstra(fullSupplySeeds, this.multiDist, this.multiStamp);
        }
        const multiCost = this.queryMultiCostWithAccess(
          com,
          fullSupplySeeds,
          this.multiDist,
          this.multiStamp,
          fullMultiStamp,
          true,
          comRoads,
          comRail,
          comWater
        );

        if (multiCost < JAMMED_THRESHOLD) {
          // Served by bypass infra when the road-only route is jammed, a bypass hub reaches it cleanly, or it is
          // reached off-road (rail/barge anchors). Checked cheapest-first; each search runs at most once per call.
          const nonRoadMultiCost = this.queryMultiCostWithAccess(
            com,
            fullSupplySeeds,
            this.multiDist,
            this.multiStamp,
            fullMultiStamp,
            false,
            comRoads,
            comRail,
            comWater
          );
          let servedByBypassInfra = nonRoadMultiCost < JAMMED_THRESHOLD;
          if (!servedByBypassInfra) {
            if (roadProducersStamp < 0) roadProducersStamp = this.runRoadOnlyDijkstra(roadSeedList);
            const roadCost = this.queryRoadOnlyCostWithAccess(com, roadSeedList, roadProducersStamp, comRoads);
            servedByBypassInfra = roadCost >= JAMMED_THRESHOLD;
          }
          if (!servedByBypassInfra) {
            if (bypassStampId < 0) {
              this.collectBypassHubSeeds();
              // Only "< JAMMED_THRESHOLD" is asked of this search, so it may stop at that cost.
              bypassStampId =
                bypassHubSeeds.length > 0
                  ? this.runMultiModalDijkstra(bypassHubSeeds, this.bypassDist, this.bypassStamp, JAMMED_THRESHOLD)
                  : 0;
            }
            if (bypassHubSeeds.length > 0) {
              const bypassHubCost = this.queryMultiCostWithAccess(
                com,
                bypassHubSeeds,
                this.bypassDist,
                this.bypassStamp,
                bypassStampId,
                true,
                comRoads,
                comRail,
                comWater
              );
              servedByBypassInfra = bypassHubCost < JAMMED_THRESHOLD;
            }
          }

          railOrPortBypassed = servedByBypassInfra;
          stockout = false;
          bottleneckBlocked = false;
          accessScore = clamp(100 + (railOrPortBypassed ? 10 : 0) + logisticsHubBonusPct, 100, 140);
        } else {
          railOrPortBypassed = false;
          let jammedOnly = multiCost < INF_COST;
          if (!jammedOnly) {
            if (roadProducersStamp < 0) roadProducersStamp = this.runRoadOnlyDijkstra(roadSeedList);
            const roadCost = this.queryRoadOnlyCostWithAccess(com, roadSeedList, roadProducersStamp, comRoads);
            jammedOnly = roadCost >= JAMMED_THRESHOLD && roadCost < INF_COST;
          }
          if (jammedOnly) {
            // Reachable only through a severely jammed freight corridor with no rail/canal/warehouse bypass
            stockout = true;
            bottleneckBlocked = true;
            accessScore = 28;
            cause = CAUSE_JAMMED_ROAD;
          } else {
            // Completely disconnected from Stage 1/2 suppliers (or isolated behind a blockaded seaport)
            stockout = true;
            bottleneckBlocked = false;
            accessScore = 10;
            cause = hasLocalTransportLink ? CAUSE_CUT_OFF : CAUSE_NO_ROAD_LINK;
          }
        }
      }

      if (stockout && !supplyCrisesOn) {
        stockout = false;
        bottleneckBlocked = false;
        accessScore = Math.max(accessScore, 100);
        cause = CAUSE_NONE;
      }

      if (stockout) {
        stockoutBuildingCount++;
        const isMixed = getStructureZoneCategory(com.structure) === 'mixed';
        const nextStock = Math.max(12, (com.retailStock ?? 50) - (isMixed ? 16 : 28));
        const nextLv = Math.max(5, (com.landValue ?? 40) - 8);
        com.stockout = true;
        com.retailStock = nextStock;
        com.landValue = nextLv;
        if (isMultiTile(com)) {
          const { w: mw, h: mh } = getMultiTileSize(com);
          for (let dy = 0; dy < mh; dy++) {
            for (let dx = 0; dx < mw; dx++) {
              const cell = tiles[com.y + dy]?.[com.x + dx];
              if (cell && cell.structure === com.structure) {
                cell.stockout = true;
                cell.retailStock = nextStock;
                if (dx !== 0 || dy !== 0) {
                  cell.landValue = Math.max(5, (cell.landValue ?? 40) - 8);
                }
              }
            }
          }
        }
        if (bottleneckBlocked) {
          retailReachScoreSum += 0.2;
        }
      } else {
        com.stockout = false;
        if (wasStockout) {
          com.retailStock = Math.min(100, Math.max(com.retailStock ?? 75, 68));
        }
        if (isMultiTile(com)) {
          const { w: mw, h: mh } = getMultiTileSize(com);
          for (let dy = 0; dy < mh; dy++) {
            for (let dx = 0; dx < mw; dx++) {
              const cell = tiles[com.y + dy]?.[com.x + dx];
              if (cell && cell.structure === com.structure) {
                cell.stockout = false;
                if (wasStockout) {
                  cell.retailStock = com.retailStock;
                }
              }
            }
          }
        }
        retailReachScoreSum += 1.0;
      }

      comStockout.push(stockout);
      comBottleneck.push(bottleneckBlocked);
      comBypassed.push(railOrPortBypassed);
      comAccessScore.push(accessScore);
      comCause.push(stockout ? cause : CAUSE_NONE);
    }

    const factoryToRetailReachPct =
      commercials.length > 0
        ? clamp(Math.round((retailReachScoreSum / commercials.length) * 100), 0, 100)
        : extractors.length === 0 && trueProcessors.length === 0 && blockadedPorts.length > 0
          ? 0
          : 100;

    // District-Level Supply Breakdown (`DistrictSupplyStatus[]`)
    const districtStatuses: DistrictSupplyStatus[] = [];
    const allDistricts: CityDistrict[] = ctx.districts ?? [];

    for (let di = 0; di < allDistricts.length; di++) {
      const dist = allDistricts[di];
      if (dist.civId !== civId) continue;
      const distId = dist.id;
      let comCount = 0;
      let comStockouts = 0;
      let anyBottleneck = false;
      let anyBypass = false;
      let accessSum = 0;
      let sampleCount = 0;
      let indBlockadedCount = 0;
      let worstCause = CAUSE_NONE;
      let worstCauseScore = Infinity;
      let rawBlockedHere = false;

      for (let ci = 0; ci < commercials.length; ci++) {
        if (commercials[ci].districtId !== distId) continue;
        comCount++;
        sampleCount++;
        accessSum += comAccessScore[ci];
        if (comStockout[ci]) {
          comStockouts++;
          if (comCause[ci] !== CAUSE_NONE && comAccessScore[ci] < worstCauseScore) {
            worstCauseScore = comAccessScore[ci];
            worstCause = comCause[ci];
          }
        }
        if (comBottleneck[ci]) anyBottleneck = true;
        if (comBypassed[ci]) anyBypass = true;
      }

      for (let ii = 0; ii < allOwnedIndustrials.length; ii++) {
        const ind = allOwnedIndustrials[ii];
        if (ind.districtId !== distId) continue;
        sampleCount++;
        const isHub =
          ind.structure === 'warehouse' ||
          ind.structure === 'freight_depot' ||
          ind.structure === 'logistics_hub' ||
          ind.structure === 'rail_transfer_yard' ||
          ((ind.structure === 'cargo_seaport' || ind.structure === 'cargo_quay') && !ind.blockaded);
        if (isHub) anyBypass = true;
        this.collectBuildingLayerAnchors(ind, this.scratchRail, this.scratchWater);
        if (this.scratchRail.length > 0 || this.scratchWater.length > 0) anyBypass = true;
        if (processorRawBlocked.has(ind)) {
          accessSum += 45;
          anyBottleneck = true;
          rawBlockedHere = true;
        } else {
          accessSum += clamp(100 + (anyBypass ? 8 : 0) + logisticsHubBonusPct, 100, 140);
        }
      }

      for (let bi = 0; bi < blockadedPorts.length; bi++) {
        if (blockadedPorts[bi].districtId === distId) {
          sampleCount++;
          indBlockadedCount++;
          accessSum += 10;
          if (worstCause === CAUSE_NONE) worstCause = CAUSE_BLOCKADED_PORT;
        }
      }

      const distStockout =
        supplyCrisesOn &&
        (comCount > 0 ? comStockouts > 0 : sampleCount > 0 && indBlockadedCount === sampleCount);
      const supplyAccessPct =
        sampleCount > 0
          ? clamp(Math.round(accessSum / sampleCount), 0, 140)
          : clamp(100 + (logisticsHubBonusPct > 0 ? Math.round(logisticsHubBonusPct * 0.5) : 0), 0, 140);

      let retailEfficiencyMult = 1.0;
      if (distStockout) {
        const stockoutRatio = comCount > 0 ? comStockouts / comCount : 1;
        retailEfficiencyMult = Number(clamp(0.84 - stockoutRatio * 0.16, 0.68, 0.84).toFixed(2));
      } else if (anyBypass || logisticsHubBonusPct > 0) {
        const boost = (anyBypass ? 0.06 : 0) + (logisticsHubBonusPct / 18) * 0.12;
        retailEfficiencyMult = Number(clamp(1.0 + boost, 1.0, 1.18).toFixed(2));
      }

      districtStatuses.push({
        districtId: distId,
        districtName: dist.name,
        supplyAccessPct,
        stockout: distStockout,
        bottleneckBlocked: anyBottleneck,
        railOrPortBypassed: anyBypass,
        retailEfficiencyMult,
        ...districtCauseFields(supplyCrisesOn, distStockout, worstCause, rawBlockedHere, warehouseAndDepotCount > 0),
      });
    }

    const problems = supplyCrisesOn
      ? this.buildProblems(rawToFactoryReachPct, allDistricts, warehouseAndDepotCount > 0)
      : [];

    // Civ-Wide `spatialSupplyMult` in 0.72..1.18
    const hubBonus = logisticsHubBonusPct / 100;
    const isEarlyStarterWithoutSuppliers =
      extractorCount === 0 &&
      processorCount === 0 &&
      blockadedPorts.length === 0 &&
      (stockoutBuildingCount === 0 || (civ.era <= 1 && civ.population < 24));

    let spatialSupplyMult = 1.0;
    if (isEarlyStarterWithoutSuppliers) {
      spatialSupplyMult = Number(clamp(1.0 + hubBonus, 1.0, 1.18).toFixed(2));
    } else if (
      stockoutBuildingCount === 0 &&
      (rawToFactoryReachPct >= 100 || processorCount === 0) &&
      !(extractorCount === 0 && processorCount === 0 && blockadedPorts.length > 0)
    ) {
      spatialSupplyMult = Number(clamp(1.0 + hubBonus, 1.0, 1.18).toFixed(2));
    } else {
      const stockoutRatio =
        commercials.length > 0
          ? stockoutBuildingCount / commercials.length
          : blockadedPorts.length > 0 && extractorCount === 0
            ? 1.0
            : 0;
      const rawGap = (100 - rawToFactoryReachPct) / 100;
      const rawMult = 1.0 + hubBonus * (1 - stockoutRatio) - stockoutRatio * 0.28 - rawGap * 0.1;
      spatialSupplyMult = Number(clamp(rawMult, 0.72, 1.18).toFixed(2));
    }
    if (!supplyCrisesOn) {
      // Keep the logistics-hub bonus, but no shortfall can pull the multiplier under 1.
      spatialSupplyMult = Number(clamp(1.0 + hubBonus, 1.0, 1.18).toFixed(2));
    }

    return {
      civId,
      extractorCount,
      processorCount,
      warehouseAndDepotCount,
      connectedHubCount,
      rawToFactoryReachPct,
      factoryToRetailReachPct,
      stockoutBuildingCount,
      jammedFreightCorridors: this.jammedFreightCorridors,
      logisticsHubBonusPct,
      spatialSupplyMult,
      districtStatuses,
      problems,
    };
  }

  /** Nearest jammed street (worst delay / load) within JAM_SEARCH_RADIUS tiles of `(cx, cy)`, or null. */
  findWorstJam(cx: number, cy: number): Tile | null {
    const { tiles, w, h } = this;
    let best: Tile | null = null;
    let bestScore = 0;
    for (let y = Math.max(0, cy - JAM_SEARCH_RADIUS); y <= Math.min(h - 1, cy + JAM_SEARCH_RADIUS); y++) {
      const row = tiles[y];
      for (let x = Math.max(0, cx - JAM_SEARCH_RADIUS); x <= Math.min(w - 1, cx + JAM_SEARCH_RADIUS); x++) {
        const t = row[x];
        if (!isJammedFreightArterial(t) || !isRoadPassable(t)) continue;
        const score = (t.bottleneckDelaySec ?? 0) + (t.trafficLoad ?? 0) * 0.3;
        if (score > bestScore) {
          bestScore = score;
          best = t;
        }
      }
    }
    return best;
  }

  /**
   * Ranked problem spots from the per-building stockout causes (and factories cut off from raw materials). Only
   * runs real work when something is wrong: a healthy city returns an empty array without allocating a map.
   */
  buildProblems(
    rawToFactoryReachPct: number,
    allDistricts: readonly CityDistrict[],
    hasHub: boolean
  ): SupplyProblem[] {
    const { commercials, comStockout, comCause, comAccessScore, processorRawBlocked, processorRawCut } = this;
    const hasRaw = rawToFactoryReachPct < 100 && processorRawBlocked.size > 0;
    let anyStockout = false;
    for (let i = 0; i < comStockout.length && !anyStockout; i++) anyStockout = comStockout[i];
    if (!anyStockout && !hasRaw) return [];

    const districtName = (id: number | null | undefined): string | undefined => {
      if (id === null || id === undefined) return undefined;
      for (let i = 0; i < allDistricts.length; i++) if (allDistricts[i].id === id) return allDistricts[i].name;
      return undefined;
    };
    // Greedy clustering: a building joins the first group with the same cause that is in its district, or (for
    // buildings outside any district) whose first building is within PROBLEM_CELL tiles.
    const groups: ProblemGroup[] = [];
    const place = (t: Tile, cause: SupplyProblemCause, score: number, critical: boolean): void => {
      const dId = t.districtId ?? null;
      for (let gi = 0; gi < groups.length; gi++) {
        const g = groups[gi];
        if (g.cause !== cause || g.districtId !== dId) continue;
        if (dId === null && (Math.abs(g.anchor.x - t.x) > PROBLEM_CELL || Math.abs(g.anchor.y - t.y) > PROBLEM_CELL)) {
          continue;
        }
        g.count++;
        if (critical) g.critical = true;
        if (score < g.worstScore) {
          g.worstScore = score;
          g.worst = t;
        }
        return;
      }
      groups.push({ cause, count: 1, anchor: t, worst: t, worstScore: score, districtId: dId, critical });
    };

    for (let i = 0; i < commercials.length; i++) {
      if (!comStockout[i]) continue;
      const code = comCause[i];
      const cause = CAUSE_BY_CODE[code];
      if (!cause) continue;
      place(commercials[i], cause, comAccessScore[i], code !== CAUSE_JAMMED_ROAD);
    }
    if (hasRaw) {
      for (const proc of processorRawBlocked) place(proc, 'raw_cut_off', processorRawCut.has(proc) ? 0 : 1, processorRawCut.has(proc));
    }

    const list: SupplyProblem[] = [];
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi];
      const t = g.worst;
      let x = t.x;
      let y = t.y;
      let jamDelay = 0;
      if (g.cause === 'jammed_road') {
        const jam = this.findWorstJam(t.x, t.y);
        if (jam) {
          x = jam.x;
          y = jam.y;
          jamDelay = Math.round(jam.bottleneckDelaySec ?? 0);
        }
      } else if (g.cause === 'blockaded_port' && this.blockadedPorts.length > 0) {
        x = this.blockadedPorts[0].x;
        y = this.blockadedPorts[0].y;
      }
      const n = g.count;
      const shops = plural(n, 'shop', 'shops');
      const dName = districtName(g.districtId);
      const where = dName ? ` in ${dName}` : '';
      let title: string;
      let detail: string;
      switch (g.cause) {
        case 'no_suppliers':
          title = `${shops}${where} cannot get goods: nothing makes them yet`;
          detail = 'Your city has no farms, mills, mines or factories, and these shops have no street, rail or canal link either.';
          break;
        case 'no_road_link':
          title = `${shops}${where} not connected to any road`;
          detail = 'Delivery trucks have no street, rail or canal touching these shops, so stock never arrives.';
          break;
        case 'jammed_road':
          title = `${shops}${where} starved by a jammed street`;
          detail = `Goods can only reach them through a congested street${jamDelay > 0 ? ` (cars lose about ${jamDelay}s there)` : ''}, and no rail, canal or warehouse bypass is nearby.`;
          break;
        case 'blockaded_port':
          title = `${shops}${where} cut off by a blockaded port`;
          detail = 'The port that supplies them is blockaded and nothing else produces goods for them.';
          break;
        case 'cut_off':
          title = `${shops}${where} cannot be reached by any supplier`;
          detail = 'Farms or factories exist, but no street, rail or canal route links them to these shops.';
          break;
        default:
          title = `${plural(n, 'factory', 'factories')}${where} cannot get raw materials`;
          detail = g.critical
            ? 'No street, rail or canal route links these factories to a farm, mill, mine or port, so they cannot make goods.'
            : 'Raw materials only reach these factories through a jammed street, so they run slowly.';
      }
      list.push({
        cause: g.cause,
        severity: g.critical ? 'critical' : 'warn',
        x,
        y,
        buildingCount: n,
        districtName: dName,
        title,
        detail,
        fixes: supplyFixesFor(g.cause, hasHub),
      });
    }
    list.sort(
      (a, b) =>
        (a.severity === 'critical' ? 0 : 1) - (b.severity === 'critical' ? 0 : 1) ||
        b.buildingCount - a.buildingCount ||
        a.x - b.x ||
        a.y - b.y
    );
    if (list.length > MAX_SUPPLY_PROBLEMS) list.length = MAX_SUPPLY_PROBLEMS;
    return list;
  }

  /**
   * Seeds of the bypass / logistics hub search: active Warehouses and Freight Depots, non-blockaded Seaports and
   * Docks, and any primary producer that connects directly onto active rail or canal/maritime.
   */
  collectBypassHubSeeds(): void {
    const seeds = this.bypassHubSeeds;
    seeds.length = 0;
    const { activeBufferHubs, extractors, primaryProducers } = this;
    for (let i = 0; i < activeBufferHubs.length; i++) seeds.push(activeBufferHubs[i]);
    for (let i = 0; i < extractors.length; i++) {
      const t = extractors[i];
      if (t.structure === 'cargo_seaport' || t.structure === 'cargo_quay' || t.structure === 'dock') seeds.push(t);
    }
    for (let i = 0; i < primaryProducers.length; i++) {
      const p = primaryProducers[i];
      // Ports were added above (each producer tile appears once, and hubs are never producers).
      if (p.structure === 'cargo_seaport' || p.structure === 'cargo_quay' || p.structure === 'dock') continue;
      this.collectBuildingLayerAnchors(p, this.scratchRail, this.scratchWater);
      if (this.scratchRail.length > 0 || this.scratchWater.length > 0) {
        seeds.push(p);
      }
    }
  }
}

/** The spatial report, plus how many warehouses and depots are linked well enough to add the civ-wide bonus. */
export type ConnectedSupplyReport = SpatialSupplyChainReport & { connectedHubCount: number };

const EMPTY_TILES: Tile[] = [];
let sharedScratch: SupplyChainScratch | null = null;

export function evaluateSpatialSupplyChain(
  ctx: Pick<WorldContext, 'tiles' | 'districts' | 'crisisSettings'>,
  civ: Pick<Civilization, 'id' | 'era' | 'population'>,
  scanHints?: SupplyChainScanHints
): ConnectedSupplyReport {
  const tiles = ctx.tiles;
  const h = tiles.length;
  const w = h > 0 ? tiles[0].length : 0;
  const totalTiles = w * h;
  const civId = civ.id;

  if (totalTiles === 0) {
    return {
      civId,
      extractorCount: 0,
      processorCount: 0,
      warehouseAndDepotCount: 0,
      connectedHubCount: 0,
      rawToFactoryReachPct: 100,
      factoryToRetailReachPct: 100,
      stockoutBuildingCount: 0,
      jammedFreightCorridors: 0,
      logisticsHubBonusPct: 0,
      spatialSupplyMult: 1.0,
      districtStatuses: [],
      problems: [],
    };
  }

  // Fast pre-scan: check if civ even has any commercial/processor/port/canal structures before touching shared buffers
  let hasRelevantCivStructures = false;
  const hintedOwned = scanHints?.civOwnedTiles;
  if (hintedOwned) {
    for (let i = 0; i < hintedOwned.length; i++) {
      const t = hintedOwned[i];
      if (t.ownerCivId !== civId || t.structure === 'none') continue;
      const st = t.structure;
      if (
        isStage3Commercial(st) ||
        isStage2Processor(st) ||
        isStage1ExtractorOrPort(st) ||
        st === 'canal' ||
        st === 'eco_arcology' ||
        st === 'poseidon_harbor' ||
        Boolean(t.stockout)
      ) {
        hasRelevantCivStructures = true;
        break;
      }
    }
  } else {
    for (let y = 0; y < h && !hasRelevantCivStructures; y++) {
      const row = tiles[y];
      for (let x = 0; x < w; x++) {
        const t = row[x];
        if (t.ownerCivId !== civId || t.structure === 'none') continue;
        const st = t.structure;
        if (
          isStage3Commercial(st) ||
          isStage2Processor(st) ||
          isStage1ExtractorOrPort(st) ||
          st === 'canal' ||
          st === 'eco_arcology' ||
          st === 'poseidon_harbor' ||
          Boolean(t.stockout)
        ) {
          hasRelevantCivStructures = true;
          break;
        }
      }
    }
  }

  if (!hasRelevantCivStructures) {
    const districtStatuses: DistrictSupplyStatus[] = [];
    const allDistricts = ctx.districts ?? [];
    for (let i = 0; i < allDistricts.length; i++) {
      const d = allDistricts[i];
      if (d.civId !== civId) continue;
      districtStatuses.push({
        districtId: d.id,
        districtName: d.name,
        supplyAccessPct: 100,
        stockout: false,
        bottleneckBlocked: false,
        railOrPortBypassed: false,
        retailEfficiencyMult: 1.0,
      });
    }
    return {
      civId,
      extractorCount: 0,
      processorCount: 0,
      warehouseAndDepotCount: 0,
      connectedHubCount: 0,
      rawToFactoryReachPct: 100,
      factoryToRetailReachPct: 100,
      stockoutBuildingCount: 0,
      jammedFreightCorridors: 0,
      logisticsHubBonusPct: 0,
      spatialSupplyMult: 1.0,
      districtStatuses,
      problems: [],
    };
  }

  const canReuse = !supplyBuffersInUse && totalTiles <= MAX_TILES;
  let scratch: SupplyChainScratch;
  if (canReuse) {
    sharedScratch ??= new SupplyChainScratch(true, MAX_TILES);
    scratch = sharedScratch;
    supplyBuffersInUse = true;
  } else {
    scratch = new SupplyChainScratch(false, totalTiles);
  }

  try {
    return scratch.evaluate(ctx, civ, scanHints);
  } finally {
    if (canReuse) {
      scratch.releaseTiles();
      supplyBuffersInUse = false;
    }
  }
}
