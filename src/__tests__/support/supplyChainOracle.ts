/**
 * Test-only oracle: a verbatim copy of `evaluateSpatialSupplyChain` from src/sim/supplyChain.ts as merged in PR #22
 * (547780d), before the review F5/F16 performance work. Apart from the export name, the import paths, its own scratch
 * buffers and two deliberate behaviour changes (rail joins stations only through their track mouths, see
 * railStopRefusesStep below; and only connected warehouses and depots give the warehouse bonus), it is unchanged. spatialSupplyChainOracle.test.ts checks that the optimised function returns the same report
 * and leaves the same tile state (stockout, retailStock, landValue) as this one. Don't optimise or "fix" this file:
 * its job is to stay the reference.
 */
import {
  CardinalDir8,
  CityDistrict,
  Civilization,
  CommodityKind,
  DistrictSupplyStatus,
  MAP_SIZE,
  StructureType,
  Tile,
  WorldContext,
} from '../../types.ts';
import {
  BRIDGE_KIND_DEFS,
  getMultiTileSize,
  getStructureZoneCategory,
  isMultiTile,
  isMultiTilePrimary,
} from '../../sim/constants.ts';
import { isRoadPassable } from '../../sim/maritime.ts';
// The one deliberate deviation from the PR #22 reference: rail joins a station / depot / portal only through its
// track mouths, as in the optimised function (stationRailSimSockets.test.ts).
import { railStopRefusesStep } from '../../sim/railRouting.ts';
import type { ConnectedSupplyReport } from '../../sim/supplyChain.ts';

const MAX_TILES = MAP_SIZE * MAP_SIZE;
const LAYER_COUNT = 4; // 0 = Surface Road/Street, 1 = Freight Rail, 2 = Canal/Maritime, 3 = Elevated Highway Deck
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
const RAIL_COMP_STAMP_BUF = new Uint32Array(MAX_TILES);
const RAIL_BFS_QUEUE_BUF = new Int32Array(MAX_TILES);
const WATER_ANCHOR_BUF = new Uint8Array(MAX_TILES);
const HEAP_NODE_BUF = new Int32Array(MAX_NODES);
const HEAP_COST_BUF = new Float64Array(MAX_NODES);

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

const DIRS_8: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
];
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
    st === 'cargo_seaport'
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
    st === 'refinery'
  );
}

export function isStage2LogisticsBuffer(st: StructureType): boolean {
  return st === 'warehouse' || st === 'freight_depot' || st === 'logistics_hub';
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
    st === 'stock_exchange'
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
    case 'auto_plant':
      return ['tech_goods', 'manufactured_goods'];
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

function isDriveableFreightTile(t: Tile | undefined): boolean {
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

function isFreightRailTile(t: Tile | undefined, civId: number): boolean {
  if (!t || t.buildProgress < 80) return false;
  if (t.ownerCivId !== null && t.ownerCivId !== civId) return false;
  return (
    t.structure === 'rail_track' ||
    t.structure === 'rail_bridge' ||
    t.structure === 'train_station' ||
    t.structure === 'grand_central' ||
    t.structure === 'freight_depot' ||
    t.structure === 'cargo_seaport' ||
    t.structure === 'transit_portal' ||
    t.elevatedDeck?.kind === 'el_rail' ||
    t.tunnelTube?.kind === 'rail' ||
    Boolean(t.hasRailCrossing)
  );
}

function isRailTerminalStructure(st: StructureType): boolean {
  return (
    st === 'freight_depot' ||
    st === 'cargo_seaport' ||
    st === 'train_station' ||
    st === 'grand_central' ||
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
    t.structure === 'poseidon_harbor'
  );
}

function canStepRoadDirection(fromT: Tile, dx: number, dy: number, isDeck = false): boolean {
  let dir: CardinalDir8 | undefined;
  if (isDeck) {
    const ed = fromT.elevatedDeck;
    if (
      ed &&
      ed.kind === 'highway' &&
      !ed.isRamp &&
      !ed.atGrade &&
      fromT.structure !== 'highway_ramp' &&
      fromT.structure !== 'highway_interchange'
    ) {
      dir = ed.roadDir;
    }
  } else if (fromT.roadStyle === 'one_way') {
    dir = fromT.roadDir;
  }
  if (dir === undefined) return true;
  const vec = ONEWAY_VECS[dir];
  return !(dx === -vec[0] && dy === -vec[1]);
}

function collectBuildingRoadAccessIndices(
  tiles: Tile[][],
  w: number,
  h: number,
  b: Tile,
  civId: number,
  out: number[]
): void {
  out.length = 0;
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
      const nt = row[nx];
      if (nt.ownerCivId !== null && nt.ownerCivId !== civId) continue;
      if (!isDriveableFreightTile(nt)) continue;

      if (!inFootprint) {
        const distX = dx < 0 ? -dx : dx >= mw ? dx - mw + 1 : 0;
        const distY = dy < 0 ? -dy : dy >= mh ? dy - mh + 1 : 0;
        const cheb = Math.max(distX, distY);
        if (cheb === 2) {
          // Require dry non-road intermediate tile so we never jump across a 1-tile river or jammed road
          const stepX = dx < 0 ? b.x - 1 : dx >= mw ? b.x + mw : nx;
          const stepY = dy < 0 ? b.y - 1 : dy >= mh ? b.y + mh : ny;
          const mid = tiles[stepY]?.[stepX];
          if (
            !mid ||
            mid.elevation <= 0 ||
            mid.terrain === 'lava' ||
            isDriveableFreightTile(mid) ||
            (mid.ownerCivId !== null && mid.ownerCivId !== civId)
          ) {
            continue;
          }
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

      const idx = ny * w + nx;
      if (!out.includes(idx)) out.push(idx);
    }
  }
}

function collectBuildingLayerAnchors(
  tiles: Tile[][],
  w: number,
  h: number,
  b: Tile,
  civId: number,
  activeRail: Uint8Array,
  waterAnchor: Uint8Array,
  railOut: number[],
  waterOut: number[]
): void {
  railOut.length = 0;
  waterOut.length = 0;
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
        const allowRail =
          cheb <= 1
            ? nt.structure !== 'rail_bridge' && !nt.hasRailCrossing
            : isRailTerminalStructure(nt.structure);
        if (allowRail || isRailTerminalStructure(nt.structure)) {
          if (!railOut.includes(idx)) railOut.push(idx);
        }
      }

      if (waterAnchor[idx] && isMaritimeBargePassable(nt, civId)) {
        if (!waterOut.includes(idx)) waterOut.push(idx);
      } else if (cheb <= 1 && isMaritimeTransferAnchor(b, civId) && isMaritimeBargePassable(nt, civId)) {
        if (!waterOut.includes(idx)) waterOut.push(idx);
      }
    }
  }
}

function areBuildingsDirectlyAdjacent(a: Tile, b: Tile): boolean {
  const { w: aw, h: ah } = getMultiTileSize(a);
  const { w: bw, h: bh } = getMultiTileSize(b);
  const dx = Math.max(0, a.x - (b.x + bw - 1), b.x - (a.x + aw - 1));
  const dy = Math.max(0, a.y - (b.y + bh - 1), b.y - (a.y + ah - 1));
  return dx + dy <= 1;
}

export interface SupplyChainScanHints {
  civOwnedTiles?: ReadonlyArray<Tile>;
  unownedRailTiles?: ReadonlyArray<Tile>;
}

export function evaluateSpatialSupplyChainOracle(
  ctx: Pick<WorldContext, 'tiles' | 'districts'>,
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
    const civDistricts = (ctx.districts ?? []).filter((d) => d.civId === civId);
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
      districtStatuses: civDistricts.map((d) => ({
        districtId: d.id,
        districtName: d.name,
        supplyAccessPct: 100,
        stockout: false,
        bottleneckBlocked: false,
        railOrPortBypassed: false,
        retailEfficiencyMult: 1.0,
      })),
    };
  }

  const canReuse = !supplyBuffersInUse && totalTiles <= MAX_TILES;
  supplyBuffersInUse = canReuse ? true : supplyBuffersInUse;

  try {
    const roadDist = canReuse ? ROAD_DIST_BUF : new Float64Array(totalTiles * ROAD_LAYER_COUNT);
    const roadStamp = canReuse ? ROAD_STAMP_BUF : new Uint32Array(totalTiles * ROAD_LAYER_COUNT);
    const multiDist = canReuse ? MULTI_DIST_BUF : new Float64Array(totalTiles * LAYER_COUNT);
    const multiStamp = canReuse ? MULTI_STAMP_BUF : new Uint32Array(totalTiles * LAYER_COUNT);
    const bypassDist = canReuse ? BYPASS_DIST_BUF : new Float64Array(totalTiles * LAYER_COUNT);
    const bypassStamp = canReuse ? BYPASS_STAMP_BUF : new Uint32Array(totalTiles * LAYER_COUNT);
    const rawDist = canReuse ? RAW_DIST_BUF : new Float64Array(totalTiles * LAYER_COUNT);
    const rawStamp = canReuse ? RAW_STAMP_BUF : new Uint32Array(totalTiles * LAYER_COUNT);
    const activeRail = canReuse ? ACTIVE_RAIL_BUF : new Uint8Array(totalTiles);
    const railCompStamp = canReuse ? RAIL_COMP_STAMP_BUF : new Uint32Array(totalTiles);
    const railQueue = canReuse ? RAIL_BFS_QUEUE_BUF : new Int32Array(totalTiles);
    const waterAnchor = canReuse ? WATER_ANCHOR_BUF : new Uint8Array(totalTiles);
    const heap = canReuse
      ? SHARED_HEAP
      : new FreightMinHeap(new Int32Array(totalTiles * LAYER_COUNT), new Float64Array(totalTiles * LAYER_COUNT));

    activeRail.fill(0, 0, totalTiles);
    waterAnchor.fill(0, 0, totalTiles);

    const extractors: Tile[] = [];
    const blockadedPorts: Tile[] = [];
    const trueProcessors: Tile[] = [];
    const bufferHubs: Tile[] = [];
    const commercials: Tile[] = [];
    const allOwnedIndustrials: Tile[] = [];
    const railSeeds: number[] = [];

    let jammedFreightCorridors = 0;
    let activeSeaportHubCount = 0;
    let canalTileCount = 0;
    let maritimeEndpointCount = 0;
    let civHasAnyRail = false;
    let minAnchorX = w;
    let maxAnchorX = -1;
    let minAnchorY = h;
    let maxAnchorY = -1;

    const markWaterAnchor = (ax: number, ay: number): void => {
      waterAnchor[ay * w + ax] = 1;
      if (ax < minAnchorX) minAnchorX = ax;
      if (ax > maxAnchorX) maxAnchorX = ax;
      if (ay < minAnchorY) minAnchorY = ay;
      if (ay > maxAnchorY) maxAnchorY = ay;
    };

    const visitCivOwnedTile = (t: Tile): void => {
      const x = t.x;
      const y = t.y;
      if (isFreightRailTile(t, civId)) {
        railSeeds.push(y * w + x);
        civHasAnyRail = true;
      }
      if (!isStage3Commercial(t.structure) && t.stockout) {
        t.stockout = false;
      }
      if (t.buildProgress < 80 || t.structure === 'none') return;

      if (isRoadPassable(t) && isJammedFreightArterial(t)) {
        jammedFreightCorridors++;
      }

      if (t.structure === 'canal' && !t.blockaded) {
        canalTileCount++;
        maritimeEndpointCount++;
        markWaterAnchor(x, y);
      }

      if (isMultiTile(t) && !isMultiTilePrimary(t)) return;

      const st = t.structure;
      if (isStage1ExtractorOrPort(st)) {
        if ((st === 'dock' || st === 'cargo_seaport') && t.blockaded) {
          blockadedPorts.push(t);
        } else {
          extractors.push(t);
          allOwnedIndustrials.push(t);
          if (st === 'cargo_seaport' && !t.blockaded) {
            activeSeaportHubCount++;
          }
        }
        if ((st === 'dock' || st === 'cargo_seaport') && !t.blockaded) {
          maritimeEndpointCount++;
          const { w: mw, h: mh } = getMultiTileSize(t);
          for (let dy = -1; dy <= mh; dy++) {
            const ny = y + dy;
            if (ny < 0 || ny >= h) continue;
            for (let dx = -1; dx <= mw; dx++) {
              const nx = x + dx;
              if (nx < 0 || nx >= w) continue;
              if (isMaritimeBargePassable(tiles[ny][nx], civId)) {
                markWaterAnchor(nx, ny);
              }
            }
          }
        }
      } else if (isStage2TrueProcessor(st)) {
        trueProcessors.push(t);
        allOwnedIndustrials.push(t);
      } else if (isStage2LogisticsBuffer(st)) {
        bufferHubs.push(t);
        allOwnedIndustrials.push(t);
      } else if (isStage3Commercial(st)) {
        commercials.push(t);
      } else if (st === 'poseidon_harbor' && !t.blockaded) {
        maritimeEndpointCount++;
        const { w: mw, h: mh } = getMultiTileSize(t);
        for (let dy = -1; dy <= mh; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -1; dx <= mw; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= w) continue;
            if (isMaritimeBargePassable(tiles[ny][nx], civId)) {
              markWaterAnchor(nx, ny);
            }
          }
        }
      }
    };

    // Pass 1: Scan civ's owned tiles (+ unowned rail bridges/tunnels) instead of 256x256 when hints are provided
    if (hintedOwned) {
      for (let i = 0; i < hintedOwned.length; i++) {
        const t = hintedOwned[i];
        if (t.ownerCivId === civId) visitCivOwnedTile(t);
      }
      const unownedRail = scanHints?.unownedRailTiles;
      if (unownedRail && civHasAnyRail) {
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
            visitCivOwnedTile(t);
          }
        }
      }
    }

    if (!civHasAnyRail) {
      railSeeds.length = 0;
    }
    const enableMaritimeBargeLayer = maritimeEndpointCount >= 2 || canalTileCount >= 1;
    const waterMinX = Math.max(0, minAnchorX - 36);
    const waterMaxX = Math.min(w - 1, maxAnchorX + 36);
    const waterMinY = Math.max(0, minAnchorY - 36);
    const waterMaxY = Math.min(h - 1, maxAnchorY + 36);

    // Identify active Freight Rail components (must include a rail terminal/depot or >= 2 rail track/bridge tiles)
    const rCompMark = nextStamp(railCompStamp);
    for (let i = 0; i < railSeeds.length; i++) {
      const seedIdx = railSeeds[i];
      if (railCompStamp[seedIdx] === rCompMark) continue;
      railCompStamp[seedIdx] = rCompMark;
      railQueue[0] = seedIdx;
      let head = 0;
      let tail = 1;
      let hasTerminal = false;
      let dedicatedTrackTiles = 0;

      while (head < tail) {
        const cur = railQueue[head++];
        const cx = cur % w;
        const cy = (cur / w) | 0;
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
          const nx = cx + DIRS_8[d][0];
          const ny = cy + DIRS_8[d][1];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nt = tiles[ny][nx];
          if (
            d >= 4 &&
            (ctDiag & DIAG_BITS[d]) === 0 &&
            ((nt.diagEdges ?? 0) & DIAG_OPP_BITS[d]) === 0
          ) {
            continue;
          }
          const nIdx = ny * w + nx;
          if (railCompStamp[nIdx] === rCompMark) continue;
          if (isFreightRailTile(nt, civId) && !railStopRefusesStep(tiles, ct, nt)) {
            railCompStamp[nIdx] = rCompMark;
            railQueue[tail++] = nIdx;
          }
        }
      }

      if (hasTerminal || dedicatedTrackTiles >= 2) {
        for (let k = 0; k < tail; k++) {
          activeRail[railQueue[k]] = 1;
        }
      }
    }

    const extractorCount = extractors.length;
    const processorCount = trueProcessors.length + bufferHubs.length;
    const warehouseAndDepotCount = bufferHubs.length;

    const scratchRoads: number[] = [];
    const scratchRail: number[] = [];
    const scratchWater: number[] = [];

    // Helper: run 3-layer multi-modal Dijkstra from a list of seed buildings
    const runMultiModalDijkstra = (
      seeds: Tile[],
      distArr: Float64Array,
      stampArr: Uint32Array,
      seedLayer0CleanOnly: boolean
    ): number => {
      const st = nextStamp(stampArr);
      heap.reset();
      const layer1Off = totalTiles;
      const layer2Off = totalTiles * 2;
      const layer3Off = totalTiles * 3;

      const pushNode = (node: number, cost: number): void => {
        const prev = stampArr[node] === st ? distArr[node] : INF_COST;
        if (cost + 1e-6 < prev) {
          stampArr[node] = st;
          distArr[node] = cost;
          heap.push(node, cost);
        }
      };

      for (let si = 0; si < seeds.length; si++) {
        const b = seeds[si];
        collectBuildingRoadAccessIndices(tiles, w, h, b, civId, scratchRoads);
        for (let ri = 0; ri < scratchRoads.length; ri++) {
          const rIdx = scratchRoads[ri];
          const rt = tiles[(rIdx / w) | 0][rIdx % w];
          const stepCost = isJammedFreightArterial(rt) ? JAMMED_STEP_COST : 1;
          if (!seedLayer0CleanOnly || stepCost < JAMMED_THRESHOLD) {
            pushNode(rIdx, stepCost);
          } else {
            pushNode(rIdx, stepCost);
          }
          if (isHwyRampTile(rt)) {
            pushNode(layer3Off + rIdx, stepCost);
          }
        }
        collectBuildingLayerAnchors(
          tiles,
          w,
          h,
          b,
          civId,
          activeRail,
          waterAnchor,
          scratchRail,
          scratchWater
        );
        for (let i = 0; i < scratchRail.length; i++) {
          pushNode(layer1Off + scratchRail[i], 1);
        }
        if (enableMaritimeBargeLayer) {
          for (let i = 0; i < scratchWater.length; i++) {
            pushNode(layer2Off + scratchWater[i], 1);
          }
        }
      }

      while (heap.size > 0) {
        const curNode = heap.pop();
        const curCost = distArr[curNode];
        if (heap.lastPoppedCost > curCost + 1e-5) continue;
        const layer =
          curNode < layer1Off ? 0 : curNode < layer2Off ? 1 : curNode < layer3Off ? 2 : 3;
        const baseIdx = curNode - layer * totalTiles;
        const cx = baseIdx % w;
        const cy = (baseIdx / w) | 0;
        const ct = tiles[cy][cx];

        if (layer === 0) {
          // Surface Street / Road Layer expansion
          if (isHwyRampTile(ct)) {
            pushNode(layer3Off + baseIdx, curCost);
          }
          const ctDiag = ct.diagEdges ?? 0;
          const dirLim = ctDiag === 0 ? 4 : 8;
          for (let d = 0; d < dirLim; d++) {
            const dx = DIRS_8[d][0];
            const dy = DIRS_8[d][1];
            if (d >= 4 && (ctDiag & DIAG_BITS[d]) === 0) continue;
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const nt = tiles[ny][nx];
            if (nt.ownerCivId !== null && nt.ownerCivId !== civId) continue;
            if (!isDriveableFreightTile(nt)) continue;
            if (!canStepRoadDirection(ct, dx, dy, false)) continue;
            const stepCost = isJammedFreightArterial(nt) ? JAMMED_STEP_COST : 1;
            pushNode(ny * w + nx, curCost + stepCost);
          }

          // Transfer Layer 0 -> Layer 1 (Freight Rail) at stations/depots or uncongested trackside
          const ctJammed = isJammedFreightArterial(ct);
          for (let d = 0; d < 4; d++) {
            const nx = cx + DIRS_8[d][0];
            const ny = cy + DIRS_8[d][1];
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const nIdx = ny * w + nx;
            const nt = tiles[ny][nx];
            if (activeRail[nIdx]) {
              const isTerm = isRailTerminalStructure(nt.structure);
              const isCleanTrackTransfer =
                !ctJammed && nt.structure === 'rail_track' && !nt.hasRailCrossing;
              if (isTerm || isCleanTrackTransfer) {
                pushNode(layer1Off + nIdx, curCost + (isTerm ? 1 : 2));
              }
            }
            if (enableMaritimeBargeLayer && waterAnchor[nIdx] && isMaritimeBargePassable(nt, civId) && !ctJammed) {
              pushNode(layer2Off + nIdx, curCost + 1.5);
            }
          }
          if (activeRail[baseIdx] && isRailTerminalStructure(ct.structure)) {
            pushNode(layer1Off + baseIdx, curCost + 1);
          }
          if (enableMaritimeBargeLayer && waterAnchor[baseIdx] && isMaritimeBargePassable(ct, civId)) {
            pushNode(layer2Off + baseIdx, curCost + 1);
          }
        } else if (layer === 1) {
          // Layer 1: Congestion-Free Freight Rail expansion
          const ctDiag = ct.diagEdges ?? 0;
          for (let d = 0; d < 8; d++) {
            const nx = cx + DIRS_8[d][0];
            const ny = cy + DIRS_8[d][1];
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const nIdx = ny * w + nx;
            const nt = tiles[ny][nx];
            if (activeRail[nIdx]) {
              if (
                (d < 4 ||
                  (ctDiag & DIAG_BITS[d]) !== 0 ||
                  ((nt.diagEdges ?? 0) & DIAG_OPP_BITS[d]) !== 0) &&
                !railStopRefusesStep(tiles, ct, nt)
              ) {
                pushNode(layer1Off + nIdx, curCost + 0.5);
              }
            }
            if (d >= 4) continue;
            if (nt.ownerCivId !== null && nt.ownerCivId !== civId) continue;
            if (isDriveableFreightTile(nt)) {
              const canAlight =
                isRailTerminalStructure(ct.structure) ||
                (ct.structure === 'rail_track' && !ct.hasRailCrossing && !isJammedFreightArterial(nt));
              if (canAlight) {
                const roadStep = isJammedFreightArterial(nt) ? JAMMED_STEP_COST : 1;
                pushNode(nIdx, curCost + roadStep);
              }
            }
          }
          if (isDriveableFreightTile(ct) && isRailTerminalStructure(ct.structure)) {
            const roadStep = isJammedFreightArterial(ct) ? JAMMED_STEP_COST : 1;
            pushNode(baseIdx, curCost + roadStep);
          }
        } else if (layer === 2) {
          // Layer 2: Congestion-Free Canal & Maritime Barge expansion (bounded to anchor basin + margin)
          const isCanalTile = ct.structure === 'canal' || ct.structure === 'drawbridge';
          if (
            !isCanalTile &&
            (cx < waterMinX || cx > waterMaxX || cy < waterMinY || cy > waterMaxY)
          ) {
            continue;
          }
          for (let d = 0; d < 4; d++) {
            const nx = cx + DIRS_8[d][0];
            const ny = cy + DIRS_8[d][1];
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const nIdx = ny * w + nx;
            const nt = tiles[ny][nx];
            if (isMaritimeBargePassable(nt, civId)) {
              pushNode(layer2Off + nIdx, curCost + 0.6);
            }
            if (waterAnchor[baseIdx] && isDriveableFreightTile(nt)) {
              if (nt.ownerCivId === null || nt.ownerCivId === civId) {
                const roadStep = isJammedFreightArterial(nt) ? JAMMED_STEP_COST : 1;
                pushNode(nIdx, curCost + roadStep);
              }
            }
          }
          if (waterAnchor[baseIdx] && isDriveableFreightTile(ct)) {
            const roadStep = isJammedFreightArterial(ct) ? JAMMED_STEP_COST : 1;
            pushNode(baseIdx, curCost + roadStep);
          }
        } else {
          // Layer 3: Elevated Highway Deck expansion
          if (isHwyRampTile(ct)) {
            pushNode(baseIdx, curCost);
          }
          const ctDiag = ct.diagEdges ?? 0;
          const dirLim = ctDiag === 0 ? 4 : 8;
          for (let d = 0; d < dirLim; d++) {
            const dx = DIRS_8[d][0];
            const dy = DIRS_8[d][1];
            if (d >= 4 && (ctDiag & DIAG_BITS[d]) === 0) continue;
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const nt = tiles[ny][nx];
            if (nt.ownerCivId !== null && nt.ownerCivId !== civId) continue;
            if (!isDeckHwyFreightTile(nt)) continue;
            if (!canStepRoadDirection(ct, dx, dy, true)) continue;
            const stepCost = isJammedFreightArterial(nt) ? JAMMED_STEP_COST : 1;
            pushNode(layer3Off + ny * w + nx, curCost + stepCost);
          }
        }
      }

      return st;
    };

    // Helper: query best cost to building `target` on a computed 3-layer Dijkstra result
    const queryMultiCostToBuilding = (
      target: Tile,
      seeds: Tile[],
      distArr: Float64Array,
      stampArr: Uint32Array,
      st: number,
      allowLayer0 = true
    ): number => {
      for (let i = 0; i < seeds.length; i++) {
        if (seeds[i] === target) return 0;
        if (allowLayer0 && areBuildingsDirectlyAdjacent(seeds[i], target)) return 1;
      }
      let best = INF_COST;
      if (allowLayer0) {
        collectBuildingRoadAccessIndices(tiles, w, h, target, civId, scratchRoads);
        for (let i = 0; i < scratchRoads.length; i++) {
          const idx = scratchRoads[i];
          if (stampArr[idx] === st && distArr[idx] < best) {
            best = distArr[idx];
          }
        }
      }
      collectBuildingLayerAnchors(
        tiles,
        w,
        h,
        target,
        civId,
        activeRail,
        waterAnchor,
        scratchRail,
        scratchWater
      );
      const layer1Off = totalTiles;
      const layer2Off = totalTiles * 2;
      for (let i = 0; i < scratchRail.length; i++) {
        const node = layer1Off + scratchRail[i];
        if (stampArr[node] === st && distArr[node] < best) {
          best = distArr[node];
        }
      }
      for (let i = 0; i < scratchWater.length; i++) {
        const node = layer2Off + scratchWater[i];
        if (stampArr[node] === st && distArr[node] < best) {
          best = distArr[node];
        }
      }
      return best;
    };

    // Road-only Dijkstra (Surface Layer 0 + Elevated Highway Deck via ramps; no rail, no canals, no warehouse buffering)
    const runRoadOnlyDijkstra = (seeds: Tile[]): number => {
      const st = nextStamp(roadStamp);
      heap.reset();
      const deckOff = totalTiles;
      const pushRoad = (node: number, cost: number): void => {
        const prev = roadStamp[node] === st ? roadDist[node] : INF_COST;
        if (cost + 1e-6 < prev) {
          roadStamp[node] = st;
          roadDist[node] = cost;
          heap.push(node, cost);
        }
      };

      for (let si = 0; si < seeds.length; si++) {
        collectBuildingRoadAccessIndices(tiles, w, h, seeds[si], civId, scratchRoads);
        for (let ri = 0; ri < scratchRoads.length; ri++) {
          const rIdx = scratchRoads[ri];
          const rt = tiles[(rIdx / w) | 0][rIdx % w];
          const stepCost = isJammedFreightArterial(rt) ? JAMMED_STEP_COST : 1;
          pushRoad(rIdx, stepCost);
          if (isHwyRampTile(rt)) {
            pushRoad(deckOff + rIdx, stepCost);
          }
        }
      }

      while (heap.size > 0) {
        const curNode = heap.pop();
        const curCost = roadDist[curNode];
        if (heap.lastPoppedCost > curCost + 1e-5) continue;
        const isDeck = curNode >= deckOff;
        const baseIdx = isDeck ? curNode - deckOff : curNode;
        const cx = baseIdx % w;
        const cy = (baseIdx / w) | 0;
        const ct = tiles[cy][cx];
        if (isHwyRampTile(ct)) {
          pushRoad(isDeck ? baseIdx : deckOff + baseIdx, curCost);
        }
        const ctDiag = ct.diagEdges ?? 0;
        const dirLim = ctDiag === 0 ? 4 : 8;
        const layerOff = isDeck ? deckOff : 0;
        for (let d = 0; d < dirLim; d++) {
          const dx = DIRS_8[d][0];
          const dy = DIRS_8[d][1];
          if (d >= 4 && (ctDiag & DIAG_BITS[d]) === 0) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nt = tiles[ny][nx];
          if (nt.ownerCivId !== null && nt.ownerCivId !== civId) continue;
          if (isDeck ? !isDeckHwyFreightTile(nt) : !isDriveableFreightTile(nt)) continue;
          if (!canStepRoadDirection(ct, dx, dy, isDeck)) continue;
          const stepCost = isJammedFreightArterial(nt) ? JAMMED_STEP_COST : 1;
          pushRoad(layerOff + ny * w + nx, curCost + stepCost);
        }
      }
      return st;
    };

    const queryRoadOnlyCostToBuilding = (target: Tile, seeds: Tile[], st: number): number => {
      for (let i = 0; i < seeds.length; i++) {
        if (seeds[i] === target) return 0;
        if (areBuildingsDirectlyAdjacent(seeds[i], target)) return 1;
      }
      let best = INF_COST;
      collectBuildingRoadAccessIndices(tiles, w, h, target, civId, scratchRoads);
      for (let i = 0; i < scratchRoads.length; i++) {
        const idx = scratchRoads[i];
        if (roadStamp[idx] === st && roadDist[idx] < best) {
          best = roadDist[idx];
        }
      }
      return best;
    };

    // Stage 1 -> Stage 2 reachability (`rawToFactoryReachPct`)
    const allProcessors = [...trueProcessors, ...bufferHubs];
    const processorRawBlocked = new Set<Tile>();
    let rawToFactoryReachPct = 100;
    let rawStampId = 0;
    if (extractors.length > 0) {
      rawStampId = runMultiModalDijkstra(extractors, rawDist, rawStamp, false);
    }

    if (allProcessors.length === 0) {
      rawToFactoryReachPct = extractors.length === 0 && blockadedPorts.length > 0 ? 0 : 100;
    } else if (extractors.length === 0) {
      rawToFactoryReachPct = blockadedPorts.length > 0 ? 0 : 100;
    } else {
      let rawScoreSum = 0;
      for (let i = 0; i < allProcessors.length; i++) {
        const proc = allProcessors[i];
        const c = queryMultiCostToBuilding(proc, extractors, rawDist, rawStamp, rawStampId);
        if (c < JAMMED_THRESHOLD) {
          rawScoreSum += 1.0;
        } else if (c < INF_COST) {
          rawScoreSum += 0.35;
          processorRawBlocked.add(proc);
        } else {
          processorRawBlocked.add(proc);
        }
      }
      rawToFactoryReachPct = clamp(Math.round((rawScoreSum / allProcessors.length) * 100), 0, 100);
    }

    // Determine active primary/manufacturing producers vs validated logistics buffers
    const primaryProducers: Tile[] = [...extractors, ...trueProcessors];
    let roadProducersStamp = 0;
    let multiProducersStamp = 0;
    if (primaryProducers.length > 0) {
      roadProducersStamp = runRoadOnlyDijkstra(primaryProducers);
      multiProducersStamp = runMultiModalDijkstra(primaryProducers, multiDist, multiStamp, false);
    }

    // A Warehouse / Freight Depot buffers peak-hour road congestion for its local neighborhood
    // only when it has physical supply connectivity (< INF_COST, off-peak restocking) to at least one
    // primary producer or un-blockaded port (unless the city has 0 producers/ports total).
    const activeBufferHubs: Tile[] = [];
    for (let i = 0; i < bufferHubs.length; i++) {
      const hub = bufferHubs[i];
      if (primaryProducers.length > 0) {
        const c = queryMultiCostToBuilding(
          hub,
          primaryProducers,
          multiDist,
          multiStamp,
          multiProducersStamp
        );
        if (c < INF_COST) {
          activeBufferHubs.push(hub);
        }
      } else if (blockadedPorts.length === 0) {
        activeBufferHubs.push(hub);
      }
    }

    // Only connected warehouses and depots add the civ-wide bonus. With no producer or port at all there is nothing
    // to be linked to, so there a hub counts when it is on a road, rail or canal.
    let connectedHubCount = activeBufferHubs.length;
    if (primaryProducers.length === 0) {
      connectedHubCount = 0;
      for (let i = 0; i < activeBufferHubs.length; i++) {
        collectBuildingRoadAccessIndices(tiles, w, h, activeBufferHubs[i], civId, scratchRoads);
        collectBuildingLayerAnchors(
          tiles,
          w,
          h,
          activeBufferHubs[i],
          civId,
          activeRail,
          waterAnchor,
          scratchRail,
          scratchWater
        );
        if (scratchRoads.length + scratchRail.length + scratchWater.length > 0) connectedHubCount++;
      }
    }
    const hasActiveCanalNetwork = canalTileCount > 0;
    const activeLogisticsUnits =
      connectedHubCount + activeSeaportHubCount + (hasActiveCanalNetwork ? 1 : 0);
    const logisticsHubBonusPct = Math.min(18, activeLogisticsUnits * 6);

    const fullSupplySeeds: Tile[] = [...primaryProducers, ...activeBufferHubs];
    if (primaryProducers.length === 0 && activeBufferHubs.length > 0) {
      roadProducersStamp = runRoadOnlyDijkstra(activeBufferHubs);
    }
    const fullMultiStamp =
      fullSupplySeeds.length > 0
        ? runMultiModalDijkstra(fullSupplySeeds, multiDist, multiStamp, false)
        : 0;

    // Also evaluate dedicated bypass / logistics hub reach (Warehouses, Freight Depots, non-blockaded Seaports/Docks, Rail/Canals)
    const bypassHubSeeds: Tile[] = [
      ...activeBufferHubs,
      ...extractors.filter((t) => t.structure === 'cargo_seaport' || t.structure === 'dock'),
    ];
    // Include any primary producer that connects directly onto active rail or canal/maritime
    for (let i = 0; i < primaryProducers.length; i++) {
      const p = primaryProducers[i];
      if (bypassHubSeeds.includes(p)) continue;
      collectBuildingLayerAnchors(
        tiles,
        w,
        h,
        p,
        civId,
        activeRail,
        waterAnchor,
        scratchRail,
        scratchWater
      );
      if (scratchRail.length > 0 || scratchWater.length > 0) {
        bypassHubSeeds.push(p);
      }
    }
    const bypassStampId =
      bypassHubSeeds.length > 0
        ? runMultiModalDijkstra(bypassHubSeeds, bypassDist, bypassStamp, false)
        : 0;

    // Evaluate Stage 3 Commercial & Retail Consumers
    const hasAnyConfiguredSuppliers = fullSupplySeeds.length > 0 || blockadedPorts.length > 0;
    let stockoutBuildingCount = 0;
    let retailReachScoreSum = 0;

    interface CommercialEval {
      tile: Tile;
      stockout: boolean;
      bottleneckBlocked: boolean;
      railOrPortBypassed: boolean;
      accessScore: number;
    }
    const comEvals: CommercialEval[] = [];

    for (let i = 0; i < commercials.length; i++) {
      const com = commercials[i];
      const wasStockout = Boolean(com.stockout);
      collectBuildingRoadAccessIndices(tiles, w, h, com, civId, scratchRoads);
      collectBuildingLayerAnchors(
        tiles,
        w,
        h,
        com,
        civId,
        activeRail,
        waterAnchor,
        scratchRail,
        scratchWater
      );
      const hasLocalTransportLink =
        Boolean(com.roadConnected) ||
        scratchRoads.length > 0 ||
        scratchRail.length > 0 ||
        scratchWater.length > 0;

      let stockout = false;
      let bottleneckBlocked = false;
      let railOrPortBypassed = false;
      let accessScore = 100;

      if (!hasAnyConfiguredSuppliers) {
        // Starter/small town before farms/factories/ports are built: only isolated lots without transport stock out
        const allLocalRoadsJammed =
          scratchRoads.length > 0 &&
          scratchRoads.every((rIdx) => isJammedFreightArterial(tiles[(rIdx / w) | 0][rIdx % w])) &&
          scratchRail.length === 0 &&
          scratchWater.length === 0;
        if (!hasLocalTransportLink) {
          stockout = true;
          accessScore = 15;
        } else if (allLocalRoadsJammed) {
          stockout = true;
          bottleneckBlocked = true;
          accessScore = 30;
        } else {
          stockout = false;
          railOrPortBypassed = scratchRail.length > 0 || scratchWater.length > 0;
          accessScore = 100 + (railOrPortBypassed ? 8 : 0);
        }
      } else if (fullSupplySeeds.length === 0 && blockadedPorts.length > 0) {
        // Sole supplying seaport(s) are blockaded with no inland extractors/factories!
        stockout = true;
        bottleneckBlocked = false;
        accessScore = 10;
      } else {
        const roadSeedList = primaryProducers.length > 0 ? primaryProducers : activeBufferHubs;
        const roadCost = queryRoadOnlyCostToBuilding(com, roadSeedList, roadProducersStamp);
        const multiCost = queryMultiCostToBuilding(
          com,
          fullSupplySeeds,
          multiDist,
          multiStamp,
          fullMultiStamp
        );
        const bypassHubCost =
          bypassHubSeeds.length > 0
            ? queryMultiCostToBuilding(com, bypassHubSeeds, bypassDist, bypassStamp, bypassStampId)
            : INF_COST;
        const nonRoadMultiCost = queryMultiCostToBuilding(
          com,
          fullSupplySeeds,
          multiDist,
          multiStamp,
          fullMultiStamp,
          false
        );

        const bypassedJammedRoad = roadCost >= JAMMED_THRESHOLD && multiCost < JAMMED_THRESHOLD;
        const servedByBypassInfra =
          multiCost < JAMMED_THRESHOLD &&
          (bypassedJammedRoad ||
            bypassHubCost < JAMMED_THRESHOLD ||
            nonRoadMultiCost < JAMMED_THRESHOLD);

        railOrPortBypassed = servedByBypassInfra;

        if (multiCost < JAMMED_THRESHOLD) {
          stockout = false;
          bottleneckBlocked = false;
          accessScore = clamp(
            100 + (railOrPortBypassed ? 10 : 0) + logisticsHubBonusPct,
            100,
            140
          );
        } else if (multiCost < INF_COST || (roadCost >= JAMMED_THRESHOLD && roadCost < INF_COST)) {
          // Reachable only through a severely jammed freight corridor with no rail/canal/warehouse bypass
          stockout = true;
          bottleneckBlocked = true;
          accessScore = 28;
        } else {
          // Completely disconnected from Stage 1/2 suppliers (or isolated behind a blockaded seaport)
          stockout = true;
          bottleneckBlocked = false;
          accessScore = 10;
        }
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

      comEvals.push({
        tile: com,
        stockout,
        bottleneckBlocked,
        railOrPortBypassed,
        accessScore,
      });
    }

    const factoryToRetailReachPct =
      commercials.length > 0
        ? clamp(Math.round((retailReachScoreSum / commercials.length) * 100), 0, 100)
        : extractors.length === 0 && trueProcessors.length === 0 && blockadedPorts.length > 0
          ? 0
          : 100;

    // District-Level Supply Breakdown (`DistrictSupplyStatus[]`)
    const civDistricts: CityDistrict[] = (ctx.districts ?? []).filter((d) => d.civId === civId);
    const districtStatuses: DistrictSupplyStatus[] = [];

    for (let di = 0; di < civDistricts.length; di++) {
      const dist = civDistricts[di];
      const distId = dist.id;
      let comCount = 0;
      let comStockouts = 0;
      let anyBottleneck = false;
      let anyBypass = false;
      let accessSum = 0;
      let sampleCount = 0;
      let indBlockadedCount = 0;

      for (let ci = 0; ci < comEvals.length; ci++) {
        const ev = comEvals[ci];
        if (ev.tile.districtId !== distId) continue;
        comCount++;
        sampleCount++;
        accessSum += ev.accessScore;
        if (ev.stockout) comStockouts++;
        if (ev.bottleneckBlocked) anyBottleneck = true;
        if (ev.railOrPortBypassed) anyBypass = true;
      }

      for (let ii = 0; ii < allOwnedIndustrials.length; ii++) {
        const ind = allOwnedIndustrials[ii];
        if (ind.districtId !== distId) continue;
        sampleCount++;
        const isHub =
          ind.structure === 'warehouse' ||
          ind.structure === 'freight_depot' ||
          (ind.structure === 'cargo_seaport' && !ind.blockaded);
        if (isHub) anyBypass = true;
        collectBuildingLayerAnchors(
          tiles,
          w,
          h,
          ind,
          civId,
          activeRail,
          waterAnchor,
          scratchRail,
          scratchWater
        );
        if (scratchRail.length > 0 || scratchWater.length > 0) anyBypass = true;
        if (processorRawBlocked.has(ind)) {
          accessSum += 45;
          anyBottleneck = true;
        } else {
          accessSum += clamp(100 + (anyBypass ? 8 : 0) + logisticsHubBonusPct, 100, 140);
        }
      }

      for (let bi = 0; bi < blockadedPorts.length; bi++) {
        if (blockadedPorts[bi].districtId === distId) {
          sampleCount++;
          indBlockadedCount++;
          accessSum += 10;
        }
      }

      const distStockout =
        comCount > 0 ? comStockouts > 0 : sampleCount > 0 && indBlockadedCount === sampleCount;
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
      });
    }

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
      const rawMult =
        1.0 + hubBonus * (1 - stockoutRatio) - stockoutRatio * 0.28 - rawGap * 0.1;
      spatialSupplyMult = Number(clamp(rawMult, 0.72, 1.18).toFixed(2));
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
      jammedFreightCorridors,
      logisticsHubBonusPct,
      spatialSupplyMult,
      districtStatuses,
    };
  } finally {
    if (canReuse) {
      supplyBuffersInUse = false;
    }
  }
}
