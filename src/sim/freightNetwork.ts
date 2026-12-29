/**
 * Where one civ's freight can go: the tile rules and steps shared by the delivery search (`supplyChain.ts`) and the
 * connected groups (`freightComponents.ts`).
 */
import { type CardinalDir8, type CityDistrict, type StructureType, type Tile } from '../types.ts';
import {
  BRIDGE_KIND_DEFS,
  getEffectiveRoadStyle,
  getMultiTileSize,
  isMultiTile,
  isMultiTilePrimary,
} from './constants.ts';
import { isRoadPassable } from './maritime.ts';
import { isEcoArcologyOnline } from './cleanTech/ecoArcology.ts';
import { isNightlifeVenue } from './nightlife.ts';
import { RAIL_DECK, RAIL_GROUND, type RailLevel, canRailStep, hasRailLevel, railStopRefusesStep } from './railRouting.ts';

export const LAYER_COUNT = 5; // 0 = Surface Road/Street, 1 = Freight Rail, 2 = Canal/Maritime, 3 = Elevated Highway Deck, 4 = Freight Rail on a viaduct
export const JAMMED_STEP_COST = 1200;
export const TRUCK_BAN_COST = 45;

let stampCounter = 1;
/** Long-lived stamp buffers, cleared together in the (practically unreachable) case that the counter wraps round. */
export const stampBuffers: Uint32Array[] = [];

/** A fresh mark for a stamp buffer: entries holding any other value count as unset. */
export function nextStamp(buf: Uint32Array): number {
  stampCounter++;
  if (stampCounter >= 0xfffffffe) {
    for (const b of stampBuffers) b.fill(0);
    buf.fill(0);
    stampCounter = 1;
  }
  return stampCounter;
}

// The 8 neighbour steps: 4 orthogonal first, then the diagonals (1,-1), (1,1), (-1,1), (-1,-1).
export const DIR_X: readonly number[] = [1, -1, 0, 0, 1, 1, -1, -1];
export const DIR_Y: readonly number[] = [0, 0, 1, -1, -1, 1, 1, -1];
// Index of the step that undoes each step above.
const DIR_BACK: readonly number[] = [1, 0, 3, 2, 6, 7, 4, 5];
// `Tile.diagEdges` bit that allows each diagonal step (index = direction).
export const DIAG_BITS: readonly number[] = [0, 0, 0, 0, 1, 2, 4, 8];
const DIAG_OPP_BITS: readonly number[] = [0, 0, 0, 0, 4, 8, 1, 2];

export const ONEWAY_VECS: Record<CardinalDir8, readonly [number, number]> = {
  0: [0, -1],
  1: [1, -1],
  2: [1, 0],
  3: [1, 1],
  4: [0, 1],
  5: [-1, 1],
  6: [-1, 0],
  7: [-1, -1],
};

export function isStage1ExtractorOrPort(st: StructureType): boolean {
  return (
    st === 'farm' ||
    st === 'lumber_camp' ||
    st === 'mine' ||
    st === 'coal_mine' ||
    st === 'oil_derrick' ||
    st === 'ore_extractor' ||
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
    st === 'refinery' ||
    st === 'sawmill' ||
    st === 'paper_mill' ||
    st === 'grand_bakery' ||
    st === 'printing_press_works' ||
    st === 'mega_gigafactory'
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
    st === 'shophouse' ||
    st === 'mixed_block' ||
    st === 'mixed_tower' ||
    st === 'grand_central' ||
    st === 'grand_central_hall' ||
    st === 'transit_hub' ||
    st === 'stock_exchange' ||
    isNightlifeVenue(st)
  );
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

export function getDeckOneWayDir(ct: Tile): CardinalDir8 | undefined {
  const ed = ct.elevatedDeck;
  if (!ed || ed.kind !== 'highway' || ed.isRamp || ed.atGrade) return undefined;
  if (ct.structure === 'highway_ramp' || ct.structure === 'highway_interchange') return undefined;
  return ed.roadDir;
}

/** Whether `t`'s own markings (its diagonal links and one-way direction) let traffic leave it by step `d`. */
function laneLeaves(t: Tile, d: number, deck: boolean): boolean {
  if (d >= 4 && ((t.diagEdges ?? 0) & DIAG_BITS[d]) === 0) return false;
  const dir = deck ? getDeckOneWayDir(t) : t.roadStyle === 'one_way' ? t.roadDir : undefined;
  if (dir === undefined) return true;
  const vec = dir !== undefined ? ONEWAY_VECS[dir as CardinalDir8] : undefined;
  if (!vec) return true;
  return DIR_X[d] !== -vec[0] || DIR_Y[d] !== -vec[1];
}

export function isFreightRailTile(t: Tile | undefined, civId: number): boolean {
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
    t.structure === 'transit_hub' ||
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
    st === 'cargo_quay' ||
    st === 'rail_transfer_yard' ||
    st === 'train_station' ||
    st === 'grand_central' ||
    st === 'grand_central_hall' ||
    st === 'transit_hub' ||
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

export function areBuildingsDirectlyAdjacent(a: Tile, b: Tile): boolean {
  const { w: aw, h: ah } = getMultiTileSize(a);
  const { w: bw, h: bh } = getMultiTileSize(b);
  const dx = Math.max(0, a.x - (b.x + bw - 1), b.x - (a.x + aw - 1));
  const dy = Math.max(0, a.y - (b.y + bh - 1), b.y - (a.y + ah - 1));
  return dx + dy <= 1;
}

// Per-tile freight predicates for one civ, evaluated at most once per tile per call (see `SupplyChainScratch.fl`).
// Nothing they read (structure, owner, build progress, decks, traffic, terrain, blockade) changes during a call: the
// only tile writes are `stockout`, `retailStock` and `landValue`.
export const F_OWNER_OK = 1; // ownerCivId is null or this civ
export const F_DRIVE = 2; // isSurfaceFreightTile (ground street/road/ramp/interchange/road-tunnel)
export const F_JAM = 4; // isJammedFreightArterial
const F_BARGE = 8; // isMaritimeBargePassable(t, civId)
const F_TERM = 16; // isRailTerminalStructure(t.structure)
const F_CLEAN_TRACK = 32; // rail_track without a level crossing
export const F_DECK_HWY = 64; // elevated highway deck (or ramp/interchange)
export const F_RAMP = 128; // highway_ramp or highway_interchange connecting Layer 0 <-> Layer 3

function computeTileFlags(t: Tile, civId: number): number {
  let f = 0;
  if (t.ownerCivId === null || t.ownerCivId === civId) f |= F_OWNER_OK;
  if (t.structure === 'none' && !t.elevatedDeck && !t.tunnelTube) {
    // Open sea and bare ground, most of what a barge search touches: only these two can apply.
    if (isJammedFreightArterial(t)) f |= F_JAM;
    if (isMaritimeBargePassable(t, civId)) f |= F_BARGE;
    return f;
  }
  if (isSurfaceFreightTile(t)) f |= F_DRIVE;
  if (isJammedFreightArterial(t)) f |= F_JAM;
  if (isMaritimeBargePassable(t, civId)) f |= F_BARGE;
  if (isRailTerminalStructure(t.structure)) f |= F_TERM;
  if (t.structure === 'rail_track' && !t.hasRailCrossing) f |= F_CLEAN_TRACK;
  if (isDeckHwyFreightTile(t)) f |= F_DECK_HWY;
  if (isHwyRampTile(t)) f |= F_RAMP;
  return f;
}

export interface SupplyChainScanHints {
  civOwnedTiles?: ReadonlyArray<Tile>;
  unownedRailTiles?: ReadonlyArray<Tile>;
}

/** The reusable per-tile arrays behind a {@link FreightNetwork}. */
export interface FreightNetworkBuffers {
  activeRail: Uint8Array;
  railCompStamp: Uint32Array; // per (tile, rail level)
  railQueue: Int32Array; // per (tile, rail level)
  waterAnchor: Uint8Array;
  flags: Uint8Array;
  flagStamp: Uint32Array;
  lastMileStamp: Uint32Array;
}

export function newFreightNetworkBuffers(totalTiles: number): FreightNetworkBuffers {
  return {
    activeRail: new Uint8Array(totalTiles),
    railCompStamp: new Uint32Array(totalTiles * 2),
    railQueue: new Int32Array(totalTiles * 2),
    waterAnchor: new Uint8Array(totalTiles),
    flags: new Uint8Array(totalTiles),
    flagStamp: new Uint32Array(totalTiles),
    lastMileStamp: new Uint32Array(totalTiles),
  };
}

/** The most steps {@link FreightNetwork.collectSteps} can give for one node (a street: 1 + 8 + 4 x 3 + 2 + 1). */
const MAX_STEPS = 32;

/**
 * Where one civ's freight can go: which tiles carry trucks, trains and barges, where a building can load onto them,
 * and every step from one to the next. The delivery search (`supplyChain.ts`) and the connected groups
 * (`freightComponents.ts`) both walk this, so they agree on which tiles and building entrances carry freight. They can
 * still disagree about a pair of buildings: the groups ignore one-way direction on purpose (see the header of
 * `freightComponents.ts`) and the delivery search does not, so goods counted as linked may have no route that way round.
 *
 * A node is `layer * totalTiles + tileIndex` (layers: see LAYER_COUNT).
 */
export class FreightNetwork {
  readonly activeRail: Uint8Array;
  readonly railCompStamp: Uint32Array;
  readonly railQueue: Int32Array;
  readonly waterAnchor: Uint8Array;
  readonly flags: Uint8Array;
  readonly flagStamp: Uint32Array;
  readonly lastMileStamp: Uint32Array;

  // Per-call state
  tiles: Tile[][] = [];
  w = 0;
  h = 0;
  totalTiles = 0;
  civId = 0;
  flagMark = 0;
  lastMileMark = 0;
  readonly bannedDistrictIds = new Set<number>();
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

  /** Off for callers that only read the map: the scan then leaves `Tile.stockout` alone. */
  clearStockouts = false;

  // Reused per-call lists (cleared at the start of each call)
  readonly extractors: Tile[] = [];
  readonly blockadedPorts: Tile[] = [];
  readonly trueProcessors: Tile[] = [];
  readonly bufferHubs: Tile[] = [];
  readonly commercials: Tile[] = [];
  readonly allOwnedIndustrials: Tile[] = [];
  readonly railSeeds: number[] = [];
  readonly scratchRoads: number[] = [];
  readonly scratchRail: number[] = [];
  readonly scratchWater: number[] = [];

  /** Result of the last {@link collectSteps}: the nodes one step away and the cost of each step. */
  readonly stepNodes = new Int32Array(MAX_STEPS);
  readonly stepCosts = new Float64Array(MAX_STEPS);
  stepCount = 0;

  constructor(buffers: FreightNetworkBuffers) {
    this.activeRail = buffers.activeRail;
    this.railCompStamp = buffers.railCompStamp;
    this.railQueue = buffers.railQueue;
    this.waterAnchor = buffers.waterAnchor;
    this.flags = buffers.flags;
    this.flagStamp = buffers.flagStamp;
    this.lastMileStamp = buffers.lastMileStamp;
  }

  /** True when stepping through `nt` incurs the through-freight truck ban penalty (excludes highways & last-mile access). */
  isThroughTruckBanned(idx: number, nt: Tile): boolean {
    if (this.lastMileStamp[idx] === this.lastMileMark) return false;
    const banned =
      Boolean(nt.heavyTrafficBan) ||
      (nt.districtId !== null && nt.districtId !== undefined && this.bannedDistrictIds.has(nt.districtId));
    if (!banned) return false;
    if (nt.structure !== 'road' && nt.structure !== 'bridge' && nt.structure !== 'drawbridge') return false;
    const rs = getEffectiveRoadStyle(nt);
    return rs !== 'highway' && rs !== 'highway_elevated';
  }

  private markLastMileAround(list: ReadonlyArray<Tile>): void {
    const { w, h, lastMileStamp, lastMileMark } = this;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      const { w: mw, h: mh } = getMultiTileSize(b);
      for (let dy = -2; dy <= mh + 1; dy++) {
        const ny = b.y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -2; dx <= mw + 1; dx++) {
          const nx = b.x + dx;
          if (nx < 0 || nx >= w) continue;
          // Footprint interior or Manhattan distance <= 2 from footprint
          const distX = dx < 0 ? -dx : dx >= mw ? dx - mw + 1 : 0;
          const distY = dy < 0 ? -dy : dy >= mh ? dy - mh + 1 : 0;
          if (distX + distY <= 2) {
            lastMileStamp[ny * w + nx] = lastMileMark;
          }
        }
      }
    }
  }

  /** A network with its own arrays, for maps of up to `totalTiles` tiles. */
  static create(totalTiles: number): FreightNetwork {
    return new FreightNetwork(newFreightNetworkBuffers(totalTiles));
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
    if (this.clearStockouts && !isStage3Commercial(t.structure) && t.stockout) {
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
      const exhaustedDeposit =
        (st === 'coal_mine' && (t.resourceNode !== 'coal' || (t.resourceAmount ?? 1) <= 0)) ||
        (st === 'oil_derrick' && (t.resourceNode !== 'oil' || (t.resourceAmount ?? 1) <= 0));
      if (exhaustedDeposit) {
        // Exhausted mine/derrick no longer seeds Stage 1 freight reachability.
      } else if ((st === 'dock' || st === 'cargo_seaport' || st === 'cargo_quay') && t.blockaded) {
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
      if (st === 'rail_transfer_yard' && !t.blockaded) {
        this.maritimeEndpointCount++;
        this.markBargeRing(t);
      }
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

  /** {@link fl} by position: reads the tile only the first time. */
  private flAt(idx: number, x: number, y: number): number {
    return this.flagStamp[idx] === this.flagMark ? this.flags[idx] : this.fl(idx, this.tiles[y][x]);
  }

  private addStep(node: number, cost: number): void {
    this.stepNodes[this.stepCount] = node;
    this.stepCosts[this.stepCount++] = cost;
  }

  /** Steps onto rail tile `idx`, on every level that is part of an active freight line. */
  private addRailSteps(idx: number, cost: number): void {
    const active = this.activeRail[idx];
    if ((active & 1) !== 0) this.addStep(this.totalTiles + idx, cost);
    if ((active & 2) !== 0) this.addStep(this.totalTiles * 4 + idx, cost);
  }

  /** Barges go on from canals anywhere, and from open water only within reach of the civ's ports. */
  private bargesSailOn(x: number, y: number): boolean {
    if (x >= this.waterMinX && x <= this.waterMaxX && y >= this.waterMinY && y <= this.waterMaxY) return true;
    const st = this.tiles[y][x].structure;
    return st === 'canal' || st === 'drawbridge';
  }

  /**
   * Every node one step from `node`, into `stepNodes` / `stepCosts` / `stepCount`. With `twoWay`, also the nodes that
   * have a step to `node` but not from it: against a one-way street, or off a jammed street onto a barge.
   */
  collectSteps(node: number, twoWay: boolean): void {
    this.stepCount = 0;
    const { totalTiles } = this;
    if (node < totalTiles) this.collectStreetSteps(node, twoWay);
    else if (node < totalTiles * 2) this.collectRailSteps(node - totalTiles, RAIL_GROUND);
    else if (node < totalTiles * 3) this.collectBargeSteps(node - totalTiles * 2, twoWay);
    else if (node < totalTiles * 4) this.collectHighwaySteps(node - totalTiles * 3, twoWay);
    else this.collectRailSteps(node - totalTiles * 4, RAIL_DECK);
  }

  private collectStreetSteps(baseIdx: number, twoWay: boolean): void {
    const { tiles, w, h, totalTiles, activeRail, waterAnchor } = this;
    const cy = (baseIdx / w) | 0;
    const cx = baseIdx - cy * w;
    const ct = tiles[cy][cx];
    const enableMaritime = this.enableMaritimeBargeLayer;
    const layer2Off = totalTiles * 2;
    const layer3Off = totalTiles * 3;
    // Surface Street / Road Layer expansion
    const ctFlags = this.fl(baseIdx, ct);
    if ((ctFlags & F_RAMP) !== 0) {
      this.addStep(layer3Off + baseIdx, 0);
    }
    const ctDiag = ct.diagEdges ?? 0;
    const dirLim = ctDiag === 0 && !twoWay ? 4 : 8;
    const oneWayDir = ct.roadStyle === 'one_way' ? ct.roadDir : undefined;
    let backX = 2;
    let backY = 2;
    if (oneWayDir !== undefined) {
      const vec = ONEWAY_VECS[oneWayDir];
      if (vec) {
        backX = -vec[0];
        backY = -vec[1];
      }
    }
    for (let d = 0; d < dirLim; d++) {
      const linked = d < 4 || (ctDiag & DIAG_BITS[d]) !== 0;
      if (!linked && !twoWay) continue;
      const dx = DIR_X[d];
      const dy = DIR_Y[d];
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const nIdx = ny * w + nx;
      const nf = this.flAt(nIdx, nx, ny);
      if ((nf & F_OWNER_OK) === 0 || (nf & F_DRIVE) === 0) continue;
      if (!linked || (dx === backX && dy === backY)) {
        if (!twoWay || !laneLeaves(tiles[ny][nx], DIR_BACK[d], false)) continue;
      }
      const stepCost =
        ((nf & F_JAM) !== 0 ? JAMMED_STEP_COST : 1) +
        (this.isThroughTruckBanned(nIdx, tiles[ny][nx]) ? TRUCK_BAN_COST : 0);
      this.addStep(nIdx, stepCost);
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
      const nf = this.flAt(nIdx, nx, ny);
      if (railHere) {
        const isTerm = (nf & F_TERM) !== 0;
        const isCleanTrackTransfer = !ctJammed && (nf & F_CLEAN_TRACK) !== 0;
        if (isTerm || isCleanTrackTransfer) {
          this.addRailSteps(nIdx, isTerm ? 1 : 2);
        }
      }
      if (waterHere && (nf & F_BARGE) !== 0 && (!ctJammed || twoWay)) {
        this.addStep(layer2Off + nIdx, 1.5);
      }
    }
    if (activeRail[baseIdx] && (ctFlags & F_TERM) !== 0) {
      this.addRailSteps(baseIdx, 1);
    }
    if (enableMaritime && waterAnchor[baseIdx] && (ctFlags & F_BARGE) !== 0) {
      this.addStep(layer2Off + baseIdx, 1);
    }
  }

  private collectRailSteps(baseIdx: number, level: RailLevel): void {
    const { tiles, w, h, totalTiles, activeRail } = this;
    const cy = (baseIdx / w) | 0;
    const cx = baseIdx - cy * w;
    const ct = tiles[cy][cx];
    const layer1Off = totalTiles;
    const layer4Off = totalTiles * 4;
    // Layers 1 and 4: Congestion-Free Freight Rail expansion, on the ground and on the viaduct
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
            this.addStep(layer1Off + nIdx, 0.5);
          }
        } else {
          if ((active & 1) !== 0 && canRailStep(tiles, ct, level, nt, RAIL_GROUND)) {
            this.addStep(layer1Off + nIdx, 0.5);
          }
          if ((active & 2) !== 0 && canRailStep(tiles, ct, level, nt, RAIL_DECK)) {
            this.addStep(layer4Off + nIdx, 0.5);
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
          this.addStep(nIdx, nJammed ? JAMMED_STEP_COST : 1);
        }
      }
    }
    if ((ctFlags & F_DRIVE) !== 0 && ctTerm) {
      const roadStep = (ctFlags & F_JAM) !== 0 ? JAMMED_STEP_COST : 1;
      this.addStep(baseIdx, roadStep);
    }
  }

  private collectBargeSteps(baseIdx: number, twoWay: boolean): void {
    const { w, h, totalTiles, waterAnchor } = this;
    const cy = (baseIdx / w) | 0;
    const cx = baseIdx - cy * w;
    const layer2Off = totalTiles * 2;
    // Layer 2: Congestion-Free Canal & Maritime Barge expansion (bounded to anchor basin + margin)
    const sails = this.bargesSailOn(cx, cy);
    if (!sails && !twoWay) return;
    const anchorHere = waterAnchor[baseIdx] !== 0;
    for (let d = 0; d < 4; d++) {
      const nx = cx + DIR_X[d];
      const ny = cy + DIR_Y[d];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const nIdx = ny * w + nx;
      const nf = this.flAt(nIdx, nx, ny);
      if ((nf & F_BARGE) !== 0 && (sails || this.bargesSailOn(nx, ny))) {
        this.addStep(layer2Off + nIdx, 0.6);
      }
      if (anchorHere && (nf & F_DRIVE) !== 0 && (nf & F_OWNER_OK) !== 0) {
        const roadStep = (nf & F_JAM) !== 0 ? JAMMED_STEP_COST : 1;
        this.addStep(nIdx, roadStep);
      }
    }
    if (anchorHere) {
      const ctFlags = this.flAt(baseIdx, cx, cy);
      if ((ctFlags & F_DRIVE) !== 0) {
        const roadStep = (ctFlags & F_JAM) !== 0 ? JAMMED_STEP_COST : 1;
        this.addStep(baseIdx, roadStep);
      }
    }
  }

  private collectHighwaySteps(baseIdx: number, twoWay: boolean): void {
    const { tiles, w, h, totalTiles } = this;
    const cy = (baseIdx / w) | 0;
    const cx = baseIdx - cy * w;
    const ct = tiles[cy][cx];
    const layer3Off = totalTiles * 3;
    // Layer 3: Elevated Highway Deck expansion (enters/exits surface roads strictly via highway_ramp / highway_interchange)
    const ctFlags = this.fl(baseIdx, ct);
    if ((ctFlags & F_RAMP) !== 0) {
      this.addStep(baseIdx, 0);
    }
    const ctDiag = ct.diagEdges ?? 0;
    const dirLim = ctDiag === 0 && !twoWay ? 4 : 8;
    const oneWayDir = getDeckOneWayDir(ct);
    let backX = 2;
    let backY = 2;
    if (oneWayDir !== undefined) {
      const vec = ONEWAY_VECS[oneWayDir];
      if (vec) {
        backX = -vec[0];
        backY = -vec[1];
      }
    }
    for (let d = 0; d < dirLim; d++) {
      const linked = d < 4 || (ctDiag & DIAG_BITS[d]) !== 0;
      if (!linked && !twoWay) continue;
      const dx = DIR_X[d];
      const dy = DIR_Y[d];
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const nIdx = ny * w + nx;
      const nf = this.flAt(nIdx, nx, ny);
      if ((nf & F_OWNER_OK) === 0 || (nf & F_DECK_HWY) === 0) continue;
      if (!linked || (dx === backX && dy === backY)) {
        if (!twoWay || !laneLeaves(tiles[ny][nx], DIR_BACK[d], true)) continue;
      }
      const stepCost = (nf & F_JAM) !== 0 ? JAMMED_STEP_COST : 1;
      this.addStep(layer3Off + nIdx, stepCost);
    }
  }

  /**
   * Reads the map for `civId`: its freight buildings, which rail lines are in use and where barges can load. Scans the
   * whole map when `scanHints` does not list the civ's tiles.
   */
  prepare(
    tiles: Tile[][],
    civId: number,
    scanHints: SupplyChainScanHints | undefined,
    clearStockouts: boolean,
    districts?: readonly CityDistrict[]
  ): void {
    this.clearStockouts = clearStockouts;
    this.tiles = tiles;
    this.h = tiles.length;
    this.w = this.h > 0 ? tiles[0].length : 0;
    this.totalTiles = this.w * this.h;
    this.civId = civId;
    this.flagMark = nextStamp(this.flagStamp);
    this.lastMileMark = nextStamp(this.lastMileStamp);
    this.bannedDistrictIds.clear();
    if (districts) {
      for (let i = 0; i < districts.length; i++) {
        const d = districts[i];
        if (d.policies?.heavyTrafficBan) this.bannedDistrictIds.add(d.id);
      }
    }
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
    this.railSeeds.length = 0;
    this.activeRail.fill(0, 0, this.totalTiles);
    this.waterAnchor.fill(0, 0, this.totalTiles);

    const { w, h, activeRail, railCompStamp, railQueue, railSeeds } = this;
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
            if (clearStockouts && t.stockout) t.stockout = false;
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
    this.markLastMileAround(this.extractors);
    this.markLastMileAround(this.trueProcessors);
    this.markLastMileAround(this.bufferHubs);
    this.markLastMileAround(this.commercials);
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
  }
}
