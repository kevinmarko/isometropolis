import {
  CardinalDir8,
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
import {
  BRIDGE_KIND_DEFS,
  getMultiTileSize,
  getStructureZoneCategory,
  isMultiTile,
  isMultiTilePrimary,
} from './constants.ts';
import { isRoadPassable } from './maritime.ts';
import { isEcoArcologyOnline } from './cleanTech/ecoArcology.ts';
import { isNightlifeVenue } from './nightlife.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { RAIL_DECK, RAIL_GROUND, type RailLevel, canRailStep, hasRailLevel, railStopRefusesStep } from './railRouting.ts';

const MAX_TILES = MAP_SIZE * MAP_SIZE;
const LAYER_COUNT = 5; // 0 = Surface Road/Street, 1 = Freight Rail, 2 = Canal/Maritime, 3 = Elevated Highway Deck, 4 = Freight Rail on a viaduct
const ROAD_LAYER_COUNT = 2; // 0 = Surface Road/Street, 1 = Elevated Highway Deck
const MAX_NODES = MAX_TILES * LAYER_COUNT;
const MAX_ROAD_NODES = MAX_TILES * ROAD_LAYER_COUNT;

const INF_COST = 1e9;
const JAMMED_STEP_COST = 1200;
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

let stampCounter = 1;
let supplyBuffersInUse = false;

function nextStamp(buf: Uint32Array): number {
  stampCounter++;
  if (stampCounter >= 0xfffffffe) {
    ROAD_STAMP_BUF.fill(0);
    MULTI_STAMP_BUF.fill(0);
    BYPASS_STAMP_BUF.fill(0);
    RAW_STAMP_BUF.fill(0);
    RAIL_COMP_STAMP_BUF.fill(0);
    FLAG_STAMP_BUF.fill(0);
    buf.fill(0);
    stampCounter = 1;
  }
  return stampCounter;
}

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

// The 8 neighbour steps: 4 orthogonal first, then the diagonals (1,-1), (1,1), (-1,1), (-1,-1).
const DIR_X: readonly number[] = [1, -1, 0, 0, 1, 1, -1, -1];
const DIR_Y: readonly number[] = [0, 0, 1, -1, -1, 1, 1, -1];
// `Tile.diagEdges` bit that allows each diagonal step (index = direction).
const DIAG_BITS: readonly number[] = [0, 0, 0, 0, 1, 2, 4, 8];
const DIAG_OPP_BITS: readonly number[] = [0, 0, 0, 0, 4, 8, 1, 2];

const ONEWAY_VECS: Record<CardinalDir8, readonly [number, number]> = {
  0: [0, -1],
  1: [1, -1],
  2: [1, 0],
  3: [1, 1],
  4: [0, 1],
  5: [-1, 1],
  6: [-1, 0],
  7: [-1, -1],
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function isStage1ExtractorOrPort(st: StructureType): boolean {
  return (
    st === 'farm' ||
    st === 'lumber_camp' ||
    st === 'mine' ||
    st === 'coal_mine' ||
    st === 'oil_derrick' ||
    st === 'hunting_lodge' ||
    st === 'dock' ||
    st === 'cargo_seaport' ||
    st === 'cargo_quay'
  );
}

export function isStage2TrueProcessor(st: StructureType): boolean {
  return (
    st === 'workshop' ||
    st === 'forge' ||
    st === 'factory' ||
    st === 'granary' ||
    st === 'titan_foundry' ||
    st === 'food_plant' ||
    st === 'brewery' ||
    st === 'furniture_mill' ||
    st === 'textile_plant' ||
    st === 'electronics_plant' ||
    st === 'pharma_lab' ||
    st === 'auto_plant' ||
    st === 'steel_mill' ||
    st === 'semiconductor_fab' ||
    st === 'refinery'
  );
}

export function isStage2LogisticsBuffer(st: StructureType): boolean {
  return (
    st === 'warehouse' ||
    st === 'freight_depot' ||
    st === 'logistics_hub' ||
    st === 'rail_transfer_yard'
  );
}

export function isStage2Processor(st: StructureType): boolean {
  return isStage2TrueProcessor(st) || isStage2LogisticsBuffer(st);
}

export function isStage3Commercial(st: StructureType): boolean {
  return (
    st === 'market' ||
    st === 'tavern' ||
    st === 'bistro' ||
    st === 'grocer' ||
    st === 'taproom' ||
    st === 'cocktail_bar' ||
    st === 'boutique_arcade' ||
    st === 'department_store' ||
    st === 'business_park' ||
    st === 'showroom' ||
    st === 'data_center' ||
    st === 'bank' ||
    st === 'emporium' ||
    st === 'office_tower' ||
    st === 'grand_central' ||
    st === 'grand_central_hall' ||
    st === 'stock_exchange' ||
    isNightlifeVenue(st)
  );
}

export function isSupplyChainStructure(st: StructureType): boolean {
  return (
    isStage1ExtractorOrPort(st) ||
    isStage2Processor(st) ||
    isStage3Commercial(st) ||
    getStructureZoneCategory(st) === 'commercial' ||
    getStructureZoneCategory(st) === 'industrial'
  );
}

export function getTileCommodityKinds(
  t: Pick<Tile, 'structure' | 'resourceNode' | 'blockaded'> & { resourceAmount?: number }
): CommodityKind[] {
  switch (t.structure) {
    case 'farm':
    case 'granary':
      return ['grain_food'];
    case 'lumber_camp':
      return ['raw_timber'];
    case 'mine':
      return t.resourceNode === 'gold_ore'
        ? ['raw_ore']
        : t.resourceNode === 'stone'
          ? ['raw_stone']
          : ['raw_stone', 'raw_ore'];
    case 'coal_mine':
      return t.resourceNode === 'coal' && (t.resourceAmount ?? 1) > 0 ? ['coal_fuel'] : [];
    case 'oil_derrick':
      return t.resourceNode === 'oil' && (t.resourceAmount ?? 1) > 0 ? ['crude_oil'] : [];
    case 'refinery':
      return ['refined_fuel'];
    case 'hunting_lodge':
      return ['fresh_seafood_game'];
    case 'dock':
    case 'cargo_seaport':
    case 'cargo_quay':
    case 'rail_transfer_yard':
      return t.blockaded ? [] : ['grain_food', 'manufactured_goods'];
    case 'food_plant':
      return ['processed_food'];
    case 'brewery':
      return ['brewed_goods'];
    case 'furniture_mill':
      return ['furniture_goods', 'manufactured_goods'];
    case 'textile_plant':
      return ['apparel_goods', 'manufactured_goods'];
    case 'electronics_plant':
    case 'pharma_lab':
      return ['tech_goods', 'manufactured_goods'];
    case 'auto_plant':
      return ['automobiles', 'tech_goods', 'manufactured_goods'];
    case 'steel_mill':
      return ['steel_alloys', 'manufactured_goods'];
    case 'semiconductor_fab':
      return ['semiconductors', 'tech_goods'];
    case 'logistics_hub':
      return ['manufactured_goods', 'processed_food'];
    case 'workshop':
    case 'forge':
    case 'factory':
    case 'warehouse':
    case 'freight_depot':
    case 'titan_foundry':
      return ['manufactured_goods'];
    default:
      return [];
  }
}

export function isJammedFreightArterial(t: Pick<Tile, 'bottleneckDelaySec' | 'trafficLoad'>): boolean {
  return (t.bottleneckDelaySec ?? 0) >= 22 || (t.trafficLoad ?? 0) >= 82;
}

function isSurfaceFreightTile(t: Tile | undefined): boolean {
  if (!t || t.buildProgress < 80) return false;
  return (
    isRoadPassable(t.structure) ||
    t.tunnelTube?.kind === 'road' ||
    t.structure === 'pedestrian_street'
  );
}

function isHwyRampTile(t: Tile | undefined): boolean {
  if (!t || t.buildProgress < 80) return false;
  return t.structure === 'highway_ramp' || t.structure === 'highway_interchange';
}

function isDeckHwyFreightTile(t: Tile | undefined): boolean {
  if (!t || t.buildProgress < 80) return false;
  return (
    t.elevatedDeck?.kind === 'highway' ||
    t.structure === 'highway_ramp' ||
    t.structure === 'highway_interchange'
  );
}

function getDeckOneWayDir(ct: Tile): CardinalDir8 | undefined {
  const ed = ct.elevatedDeck;
  if (!ed || ed.kind !== 'highway' || ed.isRamp || ed.atGrade) return undefined;
  if (ct.structure === 'highway_ramp' || ct.structure === 'highway_interchange') return undefined;
  return ed.roadDir;
}

function isFreightRailTile(t: Tile | undefined, civId: number): boolean {
  if (!t || t.buildProgress < 80) return false;
  if (t.ownerCivId !== null && t.ownerCivId !== civId) return false;
  // Bare ground with nothing laid over it (the bulk of the map) is not rail: skip the structure compares.
  if (t.structure === 'none' && !t.elevatedDeck && !t.tunnelTube && !t.hasRailCrossing) return false;
  return (
    t.structure === 'rail_track' ||
    t.structure === 'rail_bridge' ||
    t.structure === 'train_station' ||
    t.structure === 'grand_central' ||
    t.structure === 'grand_central_hall' ||
    t.structure === 'freight_depot' ||
    t.structure === 'cargo_seaport' ||
    t.structure === 'cargo_quay' ||
    t.structure === 'rail_transfer_yard' ||
    t.structure === 'transit_portal' ||
    t.elevatedDeck?.kind === 'el_rail' ||
    t.elevatedDeck?.kind === 'hsr' ||
    t.tunnelTube?.kind === 'rail' ||
    Boolean(t.hasRailCrossing)
  );
}

function isRailTerminalStructure(st: StructureType): boolean {
  return (
    st === 'freight_depot' ||
    st === 'cargo_seaport' ||
    st === 'rail_transfer_yard' ||
    st === 'train_station' ||
    st === 'grand_central' ||
    st === 'grand_central_hall' ||
    st === 'transit_portal'
  );
}

function isMaritimeBargePassable(t: Tile | undefined, civId: number): boolean {
  if (!t || t.terrain === 'lava' || t.blockaded) return false;
  if (
    t.structure === 'canal' ||
    t.structure === 'drawbridge' ||
    (t.structure === 'rail_bridge' && Boolean(t.underCanal))
  ) {
    return t.buildProgress >= 80 && (t.ownerCivId === null || t.ownerCivId === civId);
  }
  if (
    (t.structure === 'dock' ||
      t.structure === 'cargo_seaport' ||
      t.structure === 'cargo_quay' ||
      t.structure === 'rail_transfer_yard' ||
      t.structure === 'poseidon_harbor') &&
    t.buildProgress >= 80 &&
    t.ownerCivId === civId
  ) {
    return true;
  }
  if (t.elevation !== 0) return false;
  if (t.terrain !== 'water' && t.terrain !== 'deep_water') return false;
  if (t.structure === 'bridge') {
    if (!t.bridgeKind) return true;
    return BRIDGE_KIND_DEFS[t.bridgeKind]?.shipClearance !== 'none';
  }
  if (t.structure === 'rail_bridge') {
    if (!t.bridgeKind) return true;
    return BRIDGE_KIND_DEFS[t.bridgeKind]?.shipClearance !== 'none';
  }
  return (
    t.structure === 'none' ||
    t.structure === 'aqueduct'
  );
}

function isMaritimeTransferAnchor(t: Tile | undefined, civId: number): boolean {
  if (!t || t.ownerCivId !== civId || t.buildProgress < 80 || t.blockaded) return false;
  return (
    t.structure === 'canal' ||
    t.structure === 'dock' ||
    t.structure === 'cargo_seaport' ||
    t.structure === 'cargo_quay' ||
    t.structure === 'rail_transfer_yard' ||
    t.structure === 'poseidon_harbor'
  );
}

function areBuildingsDirectlyAdjacent(a: Tile, b: Tile): boolean {
  const { w: aw, h: ah } = getMultiTileSize(a);
  const { w: bw, h: bh } = getMultiTileSize(b);
  const dx = Math.max(0, a.x - (b.x + bw - 1), b.x - (a.x + aw - 1));
  const dy = Math.max(0, a.y - (b.y + bh - 1), b.y - (a.y + ah - 1));
  return dx + dy <= 1;
}

// Per-tile freight predicates for one civ, evaluated at most once per tile per call (see `SupplyChainScratch.fl`).
// Nothing they read (structure, owner, build progress, decks, traffic, terrain, blockade) changes during a call: the
// only tile writes are `stockout`, `retailStock` and `landValue`.
const F_OWNER_OK = 1; // ownerCivId is null or this civ
const F_DRIVE = 2; // isSurfaceFreightTile (ground street/road/ramp/interchange/road-tunnel)
const F_JAM = 4; // isJammedFreightArterial
const F_BARGE = 8; // isMaritimeBargePassable(t, civId)
const F_TERM = 16; // isRailTerminalStructure(t.structure)
const F_CLEAN_TRACK = 32; // rail_track without a level crossing
const F_DECK_HWY = 64; // elevated highway deck (or ramp/interchange)
const F_RAMP = 128; // highway_ramp or highway_interchange connecting Layer 0 <-> Layer 3

function computeTileFlags(t: Tile, civId: number): number {
  let f = 0;
  if (t.ownerCivId === null || t.ownerCivId === civId) f |= F_OWNER_OK;
  if (isSurfaceFreightTile(t)) f |= F_DRIVE;
  if (isJammedFreightArterial(t)) f |= F_JAM;
  if (isMaritimeBargePassable(t, civId)) f |= F_BARGE;
  if (isRailTerminalStructure(t.structure)) f |= F_TERM;
  if (t.structure === 'rail_track' && !t.hasRailCrossing) f |= F_CLEAN_TRACK;
  if (isDeckHwyFreightTile(t)) f |= F_DECK_HWY;
  if (isHwyRampTile(t)) f |= F_RAMP;
  return f;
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

export interface SupplyChainScanHints {
  civOwnedTiles?: ReadonlyArray<Tile>;
  unownedRailTiles?: ReadonlyArray<Tile>;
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
        'Build a Granary Farm, Lumber Mill, Stone & Ore Mine or Heavy Manufactory: nothing makes goods yet',
        'Lay a Road up to the shop so deliveries can reach it',
      ];
    case 'no_road_link':
      return [
        'Build a Road (or Railroad Track / Navigable Canal) touching the shop and join it to your street network',
        'Make sure that street leads to a Heavy Manufactory, Granary Farm or Deepwater Cargo Seaport',
      ];
    case 'jammed_road': {
      const fixes = [
        'Widen the jammed street or add a parallel Road so trucks can go around it',
        'Add a Railroad Track or Navigable Canal from the factory so freight skips the street',
      ];
      const wh = 'Build a Supply Warehouse or Freight Rail Depot near the shop to buffer peak-hour traffic';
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
class SupplyChainScratch {
  readonly roadDist: Float64Array;
  readonly roadStamp: Uint32Array;
  readonly multiDist: Float64Array;
  readonly multiStamp: Uint32Array;
  readonly bypassDist: Float64Array;
  readonly bypassStamp: Uint32Array;
  readonly rawDist: Float64Array;
  readonly rawStamp: Uint32Array;
  readonly activeRail: Uint8Array;
  readonly railCompStamp: Uint32Array;
  readonly railQueue: Int32Array;
  readonly waterAnchor: Uint8Array;
  readonly flags: Uint8Array;
  readonly flagStamp: Uint32Array;
  readonly heap: FreightMinHeap;

  // Per-call state
  tiles: Tile[][] = [];
  w = 0;
  h = 0;
  totalTiles = 0;
  civId = 0;
  flagMark = 0;
  enableMaritimeBargeLayer = false;
  waterMinX = 0;
  waterMaxX = 0;
  waterMinY = 0;
  waterMaxY = 0;
  minAnchorX = 0;
  maxAnchorX = 0;
  minAnchorY = 0;
  maxAnchorY = 0;
  jammedFreightCorridors = 0;
  activeSeaportHubCount = 0;
  canalTileCount = 0;
  maritimeEndpointCount = 0;
  civHasAnyRail = false;

  // Reused per-call lists (cleared at the start of each call)
  readonly extractors: Tile[] = [];
  readonly blockadedPorts: Tile[] = [];
  readonly trueProcessors: Tile[] = [];
  readonly bufferHubs: Tile[] = [];
  readonly commercials: Tile[] = [];
  readonly allOwnedIndustrials: Tile[] = [];
  readonly allProcessors: Tile[] = [];
  readonly primaryProducers: Tile[] = [];
  readonly activeBufferHubs: Tile[] = [];
  readonly fullSupplySeeds: Tile[] = [];
  readonly bypassHubSeeds: Tile[] = [];
  readonly railSeeds: number[] = [];
  readonly scratchRoads: number[] = [];
  readonly scratchRail: number[] = [];
  readonly scratchWater: number[] = [];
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
    if (shared) {
      this.roadDist = ROAD_DIST_BUF;
      this.roadStamp = ROAD_STAMP_BUF;
      this.multiDist = MULTI_DIST_BUF;
      this.multiStamp = MULTI_STAMP_BUF;
      this.bypassDist = BYPASS_DIST_BUF;
      this.bypassStamp = BYPASS_STAMP_BUF;
      this.rawDist = RAW_DIST_BUF;
      this.rawStamp = RAW_STAMP_BUF;
      this.activeRail = ACTIVE_RAIL_BUF;
      this.railCompStamp = RAIL_COMP_STAMP_BUF;
      this.railQueue = RAIL_BFS_QUEUE_BUF;
      this.waterAnchor = WATER_ANCHOR_BUF;
      this.flags = FLAG_BUF;
      this.flagStamp = FLAG_STAMP_BUF;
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
      this.activeRail = new Uint8Array(totalTiles);
      this.railCompStamp = new Uint32Array(totalTiles * 2);
      this.railQueue = new Int32Array(totalTiles * 2);
      this.waterAnchor = new Uint8Array(totalTiles);
      this.flags = new Uint8Array(totalTiles);
      this.flagStamp = new Uint32Array(totalTiles);
      this.heap = new FreightMinHeap(new Int32Array(nodes), new Float64Array(nodes));
    }
  }

  /** Freight flags of tile `idx` (`t` must be the tile at `idx`), computed once per call. */
  fl(idx: number, t: Tile): number {
    if (this.flagStamp[idx] === this.flagMark) return this.flags[idx];
    const f = computeTileFlags(t, this.civId);
    this.flagStamp[idx] = this.flagMark;
    this.flags[idx] = f;
    return f;
  }

  markWaterAnchor(ax: number, ay: number): void {
    this.waterAnchor[ay * this.w + ax] = 1;
    if (ax < this.minAnchorX) this.minAnchorX = ax;
    if (ax > this.maxAnchorX) this.maxAnchorX = ax;
    if (ay < this.minAnchorY) this.minAnchorY = ay;
    if (ay > this.maxAnchorY) this.maxAnchorY = ay;
  }

  markBargeRing(t: Tile): void {
    const { tiles, w, h, civId } = this;
    const { w: mw, h: mh } = getMultiTileSize(t);
    for (let dy = -1; dy <= mh; dy++) {
      const ny = t.y + dy;
      if (ny < 0 || ny >= h) continue;
      for (let dx = -1; dx <= mw; dx++) {
        const nx = t.x + dx;
        if (nx < 0 || nx >= w) continue;
        if (isMaritimeBargePassable(tiles[ny][nx], civId)) {
          this.markWaterAnchor(nx, ny);
        }
      }
    }
  }

  visitCivOwnedTile(t: Tile): void {
    const civId = this.civId;
    if (isFreightRailTile(t, civId)) {
      this.railSeeds.push(t.y * this.w + t.x);
      this.civHasAnyRail = true;
    }
    if (!isStage3Commercial(t.structure) && t.stockout) {
      t.stockout = false;
    }
    if (t.buildProgress < 80 || t.structure === 'none') return;

    if (isRoadPassable(t) && isJammedFreightArterial(t)) {
      this.jammedFreightCorridors++;
    }

    if (t.structure === 'canal' && !t.blockaded) {
      this.canalTileCount++;
      this.maritimeEndpointCount++;
      this.markWaterAnchor(t.x, t.y);
    }

    if (isMultiTile(t) && !isMultiTilePrimary(t)) return;

    const st = t.structure;
    if (isStage1ExtractorOrPort(st)) {
      if ((st === 'dock' || st === 'cargo_seaport' || st === 'cargo_quay') && t.blockaded) {
        this.blockadedPorts.push(t);
      } else {
        this.extractors.push(t);
        this.allOwnedIndustrials.push(t);
        if ((st === 'cargo_seaport' || st === 'cargo_quay') && !t.blockaded) {
          this.activeSeaportHubCount++;
        }
      }
      if ((st === 'dock' || st === 'cargo_seaport' || st === 'cargo_quay') && !t.blockaded) {
        this.maritimeEndpointCount++;
        this.markBargeRing(t);
      }
    } else if (isStage2TrueProcessor(st)) {
      this.trueProcessors.push(t);
      this.allOwnedIndustrials.push(t);
    } else if (isStage2LogisticsBuffer(st)) {
      this.bufferHubs.push(t);
      this.allOwnedIndustrials.push(t);
    } else if (isStage3Commercial(st)) {
      this.commercials.push(t);
    } else if (st === 'eco_arcology' && isEcoArcologyOnline(t)) {
      // the tower's hydroponic farms are a food source: a stage-1 supplier, but not a freight industrial
      this.extractors.push(t);
    } else if (st === 'poseidon_harbor' && !t.blockaded) {
      this.maritimeEndpointCount++;
      this.markBargeRing(t);
    }
  }

  /** Driveable tiles in the 1- and 2-ring around building `b` that freight can reach it from (each index once). */
  collectBuildingRoadAccessIndices(b: Tile, out: number[]): void {
    out.length = 0;
    const { tiles, w, h } = this;
    const { w: mw, h: mh } = getMultiTileSize(b);
    // Check 1-ring and 2-ring around building footprint without jumping across water or roads
    for (let dy = -2; dy <= mh + 1; dy++) {
      const ny = b.y + dy;
      if (ny < 0 || ny >= h) continue;
      const row = tiles[ny];
      for (let dx = -2; dx <= mw + 1; dx++) {
        const nx = b.x + dx;
        if (nx < 0 || nx >= w) continue;
        // Skip interior of footprint unless footprint itself is driveable
        const inFootprint = dx >= 0 && dx < mw && dy >= 0 && dy < mh;
        const idx = ny * w + nx;
        const f = this.fl(idx, row[nx]);
        if ((f & F_OWNER_OK) === 0 || (f & F_DRIVE) === 0) continue;

        if (!inFootprint) {
          const distX = dx < 0 ? -dx : dx >= mw ? dx - mw + 1 : 0;
          const distY = dy < 0 ? -dy : dy >= mh ? dy - mh + 1 : 0;
          const cheb = Math.max(distX, distY);
          if (cheb === 2) {
            // Require dry non-road intermediate tile so we never jump across a 1-tile river or jammed road
            const stepX = dx < 0 ? b.x - 1 : dx >= mw ? b.x + mw : nx;
            const stepY = dy < 0 ? b.y - 1 : dy >= mh ? b.y + mh : ny;
            if (stepX < 0 || stepX >= w || stepY < 0 || stepY >= h) continue;
            const mid = tiles[stepY][stepX];
            if (mid.elevation <= 0 || mid.terrain === 'lava') continue;
            const mf = this.fl(stepY * w + stepX, mid);
            if ((mf & F_DRIVE) !== 0 || (mf & F_OWNER_OK) === 0) continue;
          } else if (distX === 1 && distY === 1) {
            // Diagonal corner step: require at least one ortho neighbor to be dry land (don't leap diagonally across water)
            const cX = dx < 0 ? b.x - 1 : b.x + mw;
            const cY = dy < 0 ? b.y - 1 : b.y + mh;
            const o1 = tiles[b.y]?.[cX];
            const o2 = tiles[cY]?.[b.x];
            const dry1 = Boolean(o1 && o1.elevation > 0 && o1.terrain !== 'lava');
            const dry2 = Boolean(o2 && o2.elevation > 0 && o2.terrain !== 'lava');
            if (!dry1 && !dry2) continue;
          }
        }

        // The (dx, dy) loop visits each index once, so no duplicate check is needed.
        out.push(idx);
      }
    }
  }

  /** Relaxes rail tile `idx` on every level that is part of an active freight line. */
  relaxRailLevels(distArr: Float64Array, stampArr: Uint32Array, st: number, idx: number, cost: number): void {
    const active = this.activeRail[idx];
    if ((active & 1) !== 0) relaxNode(distArr, stampArr, st, this.heap, this.totalTiles + idx, cost);
    if ((active & 2) !== 0) relaxNode(distArr, stampArr, st, this.heap, this.totalTiles * 4 + idx, cost);
  }

  /** Active-rail and barge anchors around building `b` (each index once per list). */
  collectBuildingLayerAnchors(b: Tile, railOut: number[], waterOut: number[]): void {
    railOut.length = 0;
    waterOut.length = 0;
    const { tiles, w, h, activeRail, waterAnchor } = this;
    const bIsTransferAnchor = isMaritimeTransferAnchor(b, this.civId);
    const { w: mw, h: mh } = getMultiTileSize(b);
    for (let dy = -2; dy <= mh + 1; dy++) {
      const ny = b.y + dy;
      if (ny < 0 || ny >= h) continue;
      const row = tiles[ny];
      for (let dx = -2; dx <= mw + 1; dx++) {
        const nx = b.x + dx;
        if (nx < 0 || nx >= w) continue;
        const distX = dx < 0 ? -dx : dx >= mw ? dx - mw + 1 : 0;
        const distY = dy < 0 ? -dy : dy >= mh ? dy - mh + 1 : 0;
        const cheb = Math.max(distX, distY);
        const nt = row[nx];
        const idx = ny * w + nx;

        if (cheb === 2) {
          const stepX = dx < 0 ? b.x - 1 : dx >= mw ? b.x + mw : nx;
          const stepY = dy < 0 ? b.y - 1 : dy >= mh ? b.y + mh : ny;
          const mid = tiles[stepY]?.[stepX];
          if (!mid || mid.elevation <= 0 || mid.terrain === 'lava') continue;
        }

        if (activeRail[idx]) {
          if (
            isRailTerminalStructure(nt.structure) ||
            (cheb <= 1 && nt.structure !== 'rail_bridge' && !nt.hasRailCrossing)
          ) {
            railOut.push(idx);
          }
        }

        if ((waterAnchor[idx] || (cheb <= 1 && bIsTransferAnchor)) && (this.fl(idx, nt) & F_BARGE) !== 0) {
          waterOut.push(idx);
        }
      }
    }
  }

  /**
   * 3-layer multi-modal Dijkstra from a list of seed buildings. Returns the stamp that marks this run's entries in
   * `distArr`. With `stopAtCost` finite, the search stops once the cheapest open entry costs at least that much:
   * every node whose final cost is below `stopAtCost` then has exactly the value a full run would give it, so only
   * use it when the caller compares costs against `stopAtCost` and nothing else.
   */
  runMultiModalDijkstra(seeds: Tile[], distArr: Float64Array, stampArr: Uint32Array, stopAtCost = Infinity): number {
    const st = nextStamp(stampArr);
    const { tiles, w, h, totalTiles, activeRail, waterAnchor, heap, scratchRoads, scratchRail, scratchWater } = this;
    const enableMaritime = this.enableMaritimeBargeLayer;
    const { waterMinX, waterMaxX, waterMinY, waterMaxY } = this;
    heap.reset();
    const layer1Off = totalTiles;
    const layer2Off = totalTiles * 2;
    const layer3Off = totalTiles * 3;
    const layer4Off = totalTiles * 4;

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
      const layer =
        curNode < layer1Off ? 0 : curNode < layer2Off ? 1 : curNode < layer3Off ? 2 : curNode < layer4Off ? 3 : 4;
      const baseIdx = curNode - layer * totalTiles;
      const cy = (baseIdx / w) | 0;
      const cx = baseIdx - cy * w;
      const ct = tiles[cy][cx];

      if (layer === 0) {
        // Surface Street / Road Layer expansion
        const ctFlags = this.fl(baseIdx, ct);
        if ((ctFlags & F_RAMP) !== 0) {
          relaxNode(distArr, stampArr, st, heap, layer3Off + baseIdx, curCost);
        }
        const ctDiag = ct.diagEdges ?? 0;
        const dirLim = ctDiag === 0 ? 4 : 8;
        const oneWayDir = ct.roadStyle === 'one_way' ? ct.roadDir : undefined;
        let backX = 2;
        let backY = 2;
        if (oneWayDir !== undefined) {
          const vec = ONEWAY_VECS[oneWayDir];
          backX = -vec[0];
          backY = -vec[1];
        }
        for (let d = 0; d < dirLim; d++) {
          if (d >= 4 && (ctDiag & DIAG_BITS[d]) === 0) continue;
          const dx = DIR_X[d];
          const dy = DIR_Y[d];
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nIdx = ny * w + nx;
          const nf = this.fl(nIdx, tiles[ny][nx]);
          if ((nf & F_OWNER_OK) === 0 || (nf & F_DRIVE) === 0) continue;
          if (dx === backX && dy === backY) continue;
          const stepCost = (nf & F_JAM) !== 0 ? JAMMED_STEP_COST : 1;
          relaxNode(distArr, stampArr, st, heap, nIdx, curCost + stepCost);
        }

        // Transfer Layer 0 -> Layer 1 (Freight Rail) at stations/depots or uncongested trackside
        const ctJammed = (ctFlags & F_JAM) !== 0;
        for (let d = 0; d < 4; d++) {
          const nx = cx + DIR_X[d];
          const ny = cy + DIR_Y[d];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nIdx = ny * w + nx;
          const railHere = activeRail[nIdx] !== 0;
          const waterHere = enableMaritime && waterAnchor[nIdx] !== 0;
          if (!railHere && !waterHere) continue;
          const nf = this.fl(nIdx, tiles[ny][nx]);
          if (railHere) {
            const isTerm = (nf & F_TERM) !== 0;
            const isCleanTrackTransfer = !ctJammed && (nf & F_CLEAN_TRACK) !== 0;
            if (isTerm || isCleanTrackTransfer) {
              this.relaxRailLevels(distArr, stampArr, st, nIdx, curCost + (isTerm ? 1 : 2));
            }
          }
          if (waterHere && (nf & F_BARGE) !== 0 && !ctJammed) {
            relaxNode(distArr, stampArr, st, heap, layer2Off + nIdx, curCost + 1.5);
          }
        }
        if (activeRail[baseIdx] && (ctFlags & F_TERM) !== 0) {
          this.relaxRailLevels(distArr, stampArr, st, baseIdx, curCost + 1);
        }
        if (enableMaritime && waterAnchor[baseIdx] && (ctFlags & F_BARGE) !== 0) {
          relaxNode(distArr, stampArr, st, heap, layer2Off + baseIdx, curCost + 1);
        }
      } else if (layer === 1 || layer === 4) {
        // Layers 1 and 4: Congestion-Free Freight Rail expansion, on the ground and on the viaduct
        const level: RailLevel = layer === 1 ? RAIL_GROUND : RAIL_DECK;
        const ctFlags = this.fl(baseIdx, ct);
        const ctTerm = (ctFlags & F_TERM) !== 0;
        const ctCleanTrack = (ctFlags & F_CLEAN_TRACK) !== 0;
        const ctDiag = ct.diagEdges ?? 0;
        for (let d = 0; d < 8; d++) {
          const nx = cx + DIR_X[d];
          const ny = cy + DIR_Y[d];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nIdx = ny * w + nx;
          const nt = tiles[ny][nx];
          const active = activeRail[nIdx];
          if (active !== 0) {
            if (ct.elevatedDeck === undefined && nt.elevatedDeck === undefined) {
              // Plain ground rail on both sides (the common case): no level rule to apply.
              if (
                (d < 4 ||
                  (ctDiag & DIAG_BITS[d]) !== 0 ||
                  ((nt.diagEdges ?? 0) & DIAG_OPP_BITS[d]) !== 0) &&
                !railStopRefusesStep(tiles, ct, nt)
              ) {
                relaxNode(distArr, stampArr, st, heap, layer1Off + nIdx, curCost + 0.5);
              }
            } else {
              if ((active & 1) !== 0 && canRailStep(tiles, ct, level, nt, RAIL_GROUND)) {
                relaxNode(distArr, stampArr, st, heap, layer1Off + nIdx, curCost + 0.5);
              }
              if ((active & 2) !== 0 && canRailStep(tiles, ct, level, nt, RAIL_DECK)) {
                relaxNode(distArr, stampArr, st, heap, layer4Off + nIdx, curCost + 0.5);
              }
            }
          }
          if (d >= 4) continue;
          const nf = this.fl(nIdx, nt);
          if ((nf & F_OWNER_OK) === 0) continue;
          if ((nf & F_DRIVE) !== 0) {
            const nJammed = (nf & F_JAM) !== 0;
            const canAlight = ctTerm || (ctCleanTrack && !nJammed);
            if (canAlight) {
              relaxNode(distArr, stampArr, st, heap, nIdx, curCost + (nJammed ? JAMMED_STEP_COST : 1));
            }
          }
        }
        if ((ctFlags & F_DRIVE) !== 0 && ctTerm) {
          const roadStep = (ctFlags & F_JAM) !== 0 ? JAMMED_STEP_COST : 1;
          relaxNode(distArr, stampArr, st, heap, baseIdx, curCost + roadStep);
        }
      } else if (layer === 2) {
        // Layer 2: Congestion-Free Canal & Maritime Barge expansion (bounded to anchor basin + margin)
        const isCanalTile = ct.structure === 'canal' || ct.structure === 'drawbridge';
        if (!isCanalTile && (cx < waterMinX || cx > waterMaxX || cy < waterMinY || cy > waterMaxY)) {
          continue;
        }
        const anchorHere = waterAnchor[baseIdx] !== 0;
        for (let d = 0; d < 4; d++) {
          const nx = cx + DIR_X[d];
          const ny = cy + DIR_Y[d];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nIdx = ny * w + nx;
          const nf = this.fl(nIdx, tiles[ny][nx]);
          if ((nf & F_BARGE) !== 0) {
            relaxNode(distArr, stampArr, st, heap, layer2Off + nIdx, curCost + 0.6);
          }
          if (anchorHere && (nf & F_DRIVE) !== 0 && (nf & F_OWNER_OK) !== 0) {
            const roadStep = (nf & F_JAM) !== 0 ? JAMMED_STEP_COST : 1;
            relaxNode(distArr, stampArr, st, heap, nIdx, curCost + roadStep);
          }
        }
        if (anchorHere) {
          const ctFlags = this.fl(baseIdx, ct);
          if ((ctFlags & F_DRIVE) !== 0) {
            const roadStep = (ctFlags & F_JAM) !== 0 ? JAMMED_STEP_COST : 1;
            relaxNode(distArr, stampArr, st, heap, baseIdx, curCost + roadStep);
          }
        }
      } else {
        // Layer 3: Elevated Highway Deck expansion (enters/exits surface roads strictly via highway_ramp / highway_interchange)
        const ctFlags = this.fl(baseIdx, ct);
        if ((ctFlags & F_RAMP) !== 0) {
          relaxNode(distArr, stampArr, st, heap, baseIdx, curCost);
        }
        const ctDiag = ct.diagEdges ?? 0;
        const dirLim = ctDiag === 0 ? 4 : 8;
        const oneWayDir = getDeckOneWayDir(ct);
        let backX = 2;
        let backY = 2;
        if (oneWayDir !== undefined) {
          const vec = ONEWAY_VECS[oneWayDir];
          backX = -vec[0];
          backY = -vec[1];
        }
        for (let d = 0; d < dirLim; d++) {
          if (d >= 4 && (ctDiag & DIAG_BITS[d]) === 0) continue;
          const dx = DIR_X[d];
          const dy = DIR_Y[d];
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nIdx = ny * w + nx;
          const nf = this.fl(nIdx, tiles[ny][nx]);
          if ((nf & F_OWNER_OK) === 0 || (nf & F_DECK_HWY) === 0) continue;
          if (dx === backX && dy === backY) continue;
          const stepCost = (nf & F_JAM) !== 0 ? JAMMED_STEP_COST : 1;
          relaxNode(distArr, stampArr, st, heap, layer3Off + nIdx, curCost + stepCost);
        }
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
        const nf = this.fl(nIdx, tiles[ny][nx]);
        if ((nf & F_OWNER_OK) === 0 || (nf & reqBit) === 0) continue;
        if (dx === backX && dy === backY) continue;
        const stepCost = (nf & F_JAM) !== 0 ? JAMMED_STEP_COST : 1;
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

  resetForCall(ctx: Pick<WorldContext, 'tiles'>, civId: number): void {
    this.tiles = ctx.tiles;
    this.h = ctx.tiles.length;
    this.w = this.h > 0 ? ctx.tiles[0].length : 0;
    this.totalTiles = this.w * this.h;
    this.civId = civId;
    this.flagMark = nextStamp(this.flagStamp);
    this.minAnchorX = this.w;
    this.maxAnchorX = -1;
    this.minAnchorY = this.h;
    this.maxAnchorY = -1;
    this.jammedFreightCorridors = 0;
    this.activeSeaportHubCount = 0;
    this.canalTileCount = 0;
    this.maritimeEndpointCount = 0;
    this.civHasAnyRail = false;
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
    this.railSeeds.length = 0;
    this.comStockout.length = 0;
    this.comBottleneck.length = 0;
    this.comBypassed.length = 0;
    this.comAccessScore.length = 0;
    this.comCause.length = 0;
    this.processorRawBlocked.clear();
    this.processorRawCut.clear();
    this.activeRail.fill(0, 0, this.totalTiles);
    this.waterAnchor.fill(0, 0, this.totalTiles);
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
  ): SpatialSupplyChainReport {
    const civId = civ.id;
    // Supply-chain crises switched off: nothing stocks out and the civ-wide multiplier never drops below 1.
    const supplyCrisesOn = isCrisisEnabled(ctx, 'supplyChain');
    this.resetForCall(ctx, civId);
    const { tiles, w, h, activeRail, railCompStamp, railQueue } = this;
    const {
      extractors,
      blockadedPorts,
      trueProcessors,
      bufferHubs,
      commercials,
      allOwnedIndustrials,
      railSeeds,
    } = this;

    // Pass 1: Scan civ's owned tiles (+ unowned rail bridges/tunnels) instead of 256x256 when hints are provided
    const hintedOwned = scanHints?.civOwnedTiles;
    if (hintedOwned) {
      for (let i = 0; i < hintedOwned.length; i++) {
        const t = hintedOwned[i];
        if (t.ownerCivId === civId) this.visitCivOwnedTile(t);
      }
      const unownedRail = scanHints?.unownedRailTiles;
      if (unownedRail && this.civHasAnyRail) {
        for (let i = 0; i < unownedRail.length; i++) {
          const t = unownedRail[i];
          if (t.ownerCivId === null && isFreightRailTile(t, civId)) {
            railSeeds.push(t.y * w + t.x);
          }
        }
      }
    } else {
      for (let y = 0; y < h; y++) {
        const row = tiles[y];
        const rowBase = y * w;
        for (let x = 0; x < w; x++) {
          const t = row[x];
          if (t.ownerCivId === null) {
            if (t.stockout) t.stockout = false;
            if (isFreightRailTile(t, civId)) {
              railSeeds.push(rowBase + x);
            }
            continue;
          }
          if (t.ownerCivId === civId) {
            this.visitCivOwnedTile(t);
          }
        }
      }
    }

    if (!this.civHasAnyRail) {
      railSeeds.length = 0;
    }
    this.enableMaritimeBargeLayer = this.maritimeEndpointCount >= 2 || this.canalTileCount >= 1;
    this.waterMinX = Math.max(0, this.minAnchorX - 36);
    this.waterMaxX = Math.min(w - 1, this.maxAnchorX + 36);
    this.waterMinY = Math.max(0, this.minAnchorY - 36);
    this.waterMaxY = Math.min(h - 1, this.maxAnchorY + 36);

    // Identify active Freight Rail components (must include a rail terminal/depot or >= 2 rail track/bridge tiles).
    // Nodes are (tile, level): a viaduct over track is two separate lines unless a ramp or station joins them.
    const rCompMark = nextStamp(railCompStamp);
    for (let i = 0; i < railSeeds.length; i++) {
      const seedIdx = railSeeds[i];
      const seedTile = tiles[(seedIdx / w) | 0][seedIdx % w];
      for (let seedLevel = RAIL_GROUND as number; seedLevel <= RAIL_DECK; seedLevel++) {
        const seedNode = seedIdx * 2 + seedLevel;
        if (railCompStamp[seedNode] === rCompMark || !hasRailLevel(seedTile, seedLevel as RailLevel)) continue;
        railCompStamp[seedNode] = rCompMark;
        railQueue[0] = seedNode;
        let head = 0;
        let tail = 1;
        let hasTerminal = false;
        let dedicatedTrackTiles = 0;

        while (head < tail) {
          const cur = railQueue[head++];
          const curIdx = cur >> 1;
          const level = (cur & 1) as RailLevel;
          const cx = curIdx % w;
          const cy = (curIdx / w) | 0;
          const ct = tiles[cy][cx];
          if (isRailTerminalStructure(ct.structure)) hasTerminal = true;
          if (
            ct.structure === 'rail_track' ||
            ct.structure === 'rail_bridge' ||
            ct.elevatedDeck?.kind === 'el_rail' ||
            ct.tunnelTube?.kind === 'rail'
          ) {
            dedicatedTrackTiles++;
          }
          // Expand 4-orthogonally + 45° diagEdges across rail tiles & multi-tile terminal footprints
          const ctDiag = ct.diagEdges ?? 0;
          for (let d = 0; d < 8; d++) {
            const nx = cx + DIR_X[d];
            const ny = cy + DIR_Y[d];
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const nt = tiles[ny][nx];
            if (
              d >= 4 &&
              (ctDiag & DIAG_BITS[d]) === 0 &&
              ((nt.diagEdges ?? 0) & DIAG_OPP_BITS[d]) === 0
            ) {
              continue;
            }
            if (!isFreightRailTile(nt, civId)) continue;
            const nIdx = ny * w + nx;
            // Away from viaducts (almost every step) there is one level, and the diagonal check above is the rule.
            const flat = ct.elevatedDeck === undefined && nt.elevatedDeck === undefined;
            for (let nLevel = RAIL_GROUND as number; nLevel <= (flat ? RAIL_GROUND : RAIL_DECK); nLevel++) {
              const node = nIdx * 2 + nLevel;
              if (railCompStamp[node] === rCompMark) continue;
              if (flat ? railStopRefusesStep(tiles, ct, nt) : !canRailStep(tiles, ct, level, nt, nLevel as RailLevel)) continue;
              railCompStamp[node] = rCompMark;
              railQueue[tail++] = node;
            }
          }
        }

        if (hasTerminal || dedicatedTrackTiles >= 2) {
          for (let k = 0; k < tail; k++) {
            activeRail[railQueue[k] >> 1] |= 1 << (railQueue[k] & 1);
          }
        }
      }
    }

    const extractorCount = extractors.length;
    const processorCount = trueProcessors.length + bufferHubs.length;
    const warehouseAndDepotCount = bufferHubs.length;
    const hasActiveCanalNetwork = this.canalTileCount > 0;
    const activeLogisticsUnits =
      warehouseAndDepotCount + this.activeSeaportHubCount + (hasActiveCanalNetwork ? 1 : 0);
    const logisticsHubBonusPct = Math.min(18, activeLogisticsUnits * 6);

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
        const nextStock = Math.max(12, (com.retailStock ?? 50) - 28);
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
          (ind.structure === 'cargo_seaport' && !ind.blockaded);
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
      if (t.structure === 'cargo_seaport' || t.structure === 'dock') seeds.push(t);
    }
    for (let i = 0; i < primaryProducers.length; i++) {
      const p = primaryProducers[i];
      // Ports were added above (each producer tile appears once, and hubs are never producers).
      if (p.structure === 'cargo_seaport' || p.structure === 'dock') continue;
      this.collectBuildingLayerAnchors(p, this.scratchRail, this.scratchWater);
      if (this.scratchRail.length > 0 || this.scratchWater.length > 0) {
        seeds.push(p);
      }
    }
  }
}

const EMPTY_TILES: Tile[] = [];
let sharedScratch: SupplyChainScratch | null = null;

export function evaluateSpatialSupplyChain(
  ctx: Pick<WorldContext, 'tiles' | 'districts' | 'crisisSettings'>,
  civ: Pick<Civilization, 'id' | 'era' | 'population'>,
  scanHints?: SupplyChainScanHints
): SpatialSupplyChainReport {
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
        st === 'canal'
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
          st === 'canal'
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
