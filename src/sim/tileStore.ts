import { MAP_SIZE, type Tile } from '../types.ts';
import { CANONICAL_TILE_KEYS } from './tileShape.ts';

/**
 * Sidecar Struct-of-Arrays (SoA) columnar tile store.
 *
 * Why sidecar instead of replacing `Tile` objects with prototype getters:
 * ABBA bundled benchmark (`task-317`, `createShowcaseMetropolis()`, 25 ticks x 10 frames, Apple M5 Max)
 * measured prototype-accessor `SoaTile` objects at 2.26x slower macro tick (72.35 ms -> 163.39 ms)
 * and 2.33x slower `stepRealtime` (0.225 ms -> 0.525 ms), because `withCanonicalTileShape` already
 * keeps plain tiles in one monomorphic hidden class while getters tax every un-rewritten pass.
 *
 * Keeping `WorldState.tiles` as fast plain monomorphic objects and using `TileStore` as a sidecar
 * gives the best of both worlds:
 * - Zero getter overhead on main-thread simulation & rendering.
 * - Contiguous typed-array columns (40 hot fields) for Web Worker transfer (`exportBuffers` /
 *   `importBuffers`), optional `SharedArrayBuffer` backing, and linear SIMD-friendly diffing
 *   (`diffChangedIndices` -> `applyChangedIndicesToGrid`) so the main thread only touches tiles
 *   whose values actually changed during an off-thread macro tick.
 */

export const INT_UNDEF = -2;
export const INT_NULL = -1;
export const INT_ODD = -3;

// Bit positions in `TileStore.numPresent` (Uint32Array, bits 0..14)
export const NUM_BIT_ELEVATION = 1 << 0;
export const NUM_BIT_BUILD_PROGRESS = 1 << 1;
export const NUM_BIT_TRAFFIC_LOAD = 1 << 2;
export const NUM_BIT_TRANSIT_COVERAGE = 1 << 3;
export const NUM_BIT_EDUCATION_ACCESS = 1 << 4;
export const NUM_BIT_LAND_VALUE = 1 << 5;
export const NUM_BIT_POLLUTION = 1 << 6;
export const NUM_BIT_FERTILITY = 1 << 7;
export const NUM_BIT_MOISTURE = 1 << 8;
export const NUM_BIT_WASTE_LOAD = 1 << 9;
export const NUM_BIT_ROAD_CONDITION = 1 << 10;
export const NUM_BIT_NOISE_LEVEL = 1 << 11;
export const NUM_BIT_LEVEL = 1 << 12;
export const NUM_BIT_BLESSED_TIMER = 1 << 13;
export const NUM_BIT_PLAGUE_TIMER = 1 << 14;

/** Append-only bijective string <-> uint16 intern table (`0` is reserved for `undefined`). */
export class EnumInternTable {
  private readonly names: string[] = ['']; // index 0 unused (means undefined)
  private readonly codes = new Map<string, number>();

  constructor(preseed: readonly string[]) {
    for (let i = 0; i < preseed.length; i++) {
      this.intern(preseed[i]);
    }
  }

  public intern(s: string | undefined): number {
    if (s === undefined) return 0;
    const existing = this.codes.get(s);
    if (existing !== undefined) return existing;
    const code = this.names.length;
    if (code > 0xffff) {
      throw new RangeError(`EnumInternTable overflow (>65535 entries) for "${s}"`);
    }
    this.names.push(s);
    this.codes.set(s, code);
    return code;
  }

  public codeOf(s: string | undefined): number {
    if (s === undefined) return 0;
    return this.codes.get(s) ?? 0;
  }

  public decode(code: number): string | undefined {
    return code === 0 ? undefined : this.names[code];
  }

  public snapshot(): string[] {
    return this.names.slice();
  }

  public buildRemap(remoteNames: readonly string[]): Int32Array | null {
    let needsRemap = false;
    const len = remoteNames.length;
    const map = new Int32Array(len);
    for (let i = 1; i < len; i++) {
      const name = remoteNames[i];
      const local = this.intern(name);
      map[i] = local;
      if (local !== i) needsRemap = true;
    }
    return needsRemap ? map : null;
  }
}

export const STRUCTURE_TABLE = new EnumInternTable([
  'none',
  'road',
  'bridge',
  'bike_share_dock',
  'town_hall',
  'rail_track',
  'aqueduct',
  'park',
  'drawbridge',
  'ruins',
]);
export const ZONE_TABLE = new EnumInternTable(['none', 'residential', 'commercial', 'industrial', 'mixed']);
export const MISSING_UTILITY_TABLE = new EnumInternTable(['none', 'road', 'water', 'power', 'job']);
export const MANUAL_STOP_TABLE = new EnumInternTable(['bus', 'tram', 'tour_bus']);
export const TERRAIN_TABLE = new EnumInternTable([
  'deep_water',
  'water',
  'sand',
  'grass',
  'fertile',
  'forest',
  'hill',
  'mountain',
  'lava',
  'scorched',
]);
export const RESOURCE_TABLE = new EnumInternTable([
  'none',
  'berries',
  'timber',
  'stone',
  'gold_ore',
  'coal',
  'oil',
  'fish',
]);

export const SOA_TILE_FIELDS = [
  // 17 tri-state booleans
  'powered',
  'watered',
  'roadConnected',
  'fireCoverage',
  'safetyCoverage',
  'sanitationCoverage',
  'recycleCoverage',
  'hasBusStop',
  'hasTourBusStop',
  'transferHub',
  'stockout',
  'waterPipe',
  'hasSubwayStation',
  'hasRailCrossing',
  'hasOverpass',
  'historic',
  'roadWithin4',
  // 6 string enums
  'structure',
  'zone',
  'missingUtility',
  'manualStopKind',
  'terrain',
  'resourceNode',
  // 2 integer IDs
  'ownerCivId',
  'districtId',
  // 15 Float64 numbers
  'elevation',
  'buildProgress',
  'trafficLoad',
  'transitCoverage',
  'educationAccess',
  'landValue',
  'pollution',
  'fertility',
  'moisture',
  'wasteLoad',
  'roadCondition',
  'noiseLevel',
  'level',
  'blessedTimer',
  'plagueTimer',
] as const satisfies readonly (keyof Tile)[];

export const SOA_TILE_FIELD_SET: ReadonlySet<string> = new Set<string>(SOA_TILE_FIELDS);
export const COLD_TILE_KEYS: readonly string[] = CANONICAL_TILE_KEYS.filter(
  (k) => !SOA_TILE_FIELD_SET.has(k)
);
const CANONICAL_KEY_SET: ReadonlySet<string> = new Set(CANONICAL_TILE_KEYS as readonly string[]);

const UINT8_COLS = [
  'powered',
  'watered',
  'roadConnected',
  'fireCoverage',
  'safetyCoverage',
  'sanitationCoverage',
  'recycleCoverage',
  'hasBusStop',
  'hasTourBusStop',
  'transferHub',
  'stockout',
  'waterPipe',
  'hasSubwayStation',
  'hasRailCrossing',
  'hasOverpass',
  'historic',
  'roadWithin4',
] as const;

const UINT16_COLS = [
  'structure',
  'zone',
  'missingUtility',
  'manualStopKind',
  'terrain',
  'resourceNode',
] as const;

const INT32_COLS = ['ownerCivId', 'districtId'] as const;

const FLOAT64_COLS = [
  'elevation',
  'buildProgress',
  'trafficLoad',
  'transitCoverage',
  'educationAccess',
  'landValue',
  'pollution',
  'fertility',
  'moisture',
  'wasteLoad',
  'roadCondition',
  'noiseLevel',
  'level',
  'blessedTimer',
  'plagueTimer',
] as const;

const FLOAT64_BITS = [
  NUM_BIT_ELEVATION,
  NUM_BIT_BUILD_PROGRESS,
  NUM_BIT_TRAFFIC_LOAD,
  NUM_BIT_TRANSIT_COVERAGE,
  NUM_BIT_EDUCATION_ACCESS,
  NUM_BIT_LAND_VALUE,
  NUM_BIT_POLLUTION,
  NUM_BIT_FERTILITY,
  NUM_BIT_MOISTURE,
  NUM_BIT_WASTE_LOAD,
  NUM_BIT_ROAD_CONDITION,
  NUM_BIT_NOISE_LEVEL,
  NUM_BIT_LEVEL,
  NUM_BIT_BLESSED_TIMER,
  NUM_BIT_PLAGUE_TIMER,
] as const;

function allocBuffer(byteLength: number, shared: boolean): ArrayBufferLike {
  if (shared && typeof SharedArrayBuffer !== 'undefined') {
    return new SharedArrayBuffer(byteLength);
  }
  return new ArrayBuffer(byteLength);
}

function remapUint16(col: Uint16Array, table: EnumInternTable, remoteNames: readonly string[]): void {
  const remap = table.buildRemap(remoteNames);
  if (!remap) return;
  for (let i = 0; i < col.length; i++) {
    col[i] = remap[col[i]];
  }
}

export interface TileStoreTransferSnapshot {
  width: number;
  height: number;
  enums: {
    structure: string[];
    zone: string[];
    missingUtility: string[];
    manualStopKind: string[];
    terrain: string[];
    resourceNode: string[];
  };
  oddOwnerCivIds: Array<[number, number]>;
  oddDistrictIds: Array<[number, number]>;
  buffers: Record<string, ArrayBuffer>;
}

/**
 * Sidecar columnar typed-array mirror for a `Tile[][]` grid (40 hot fields).
 * Supports `ArrayBuffer` (transferable zero-copy) and optional `SharedArrayBuffer` backing.
 */
export class TileStore {
  public readonly width: number;
  public readonly height: number;
  public readonly length: number;
  public readonly shared: boolean;

  // 17 tri-state booleans (0 = undefined, 1 = false, 2 = true)
  public readonly powered: Uint8Array;
  public readonly watered: Uint8Array;
  public readonly roadConnected: Uint8Array;
  public readonly fireCoverage: Uint8Array;
  public readonly safetyCoverage: Uint8Array;
  public readonly sanitationCoverage: Uint8Array;
  public readonly recycleCoverage: Uint8Array;
  public readonly hasBusStop: Uint8Array;
  public readonly hasTourBusStop: Uint8Array;
  public readonly transferHub: Uint8Array;
  public readonly stockout: Uint8Array;
  public readonly waterPipe: Uint8Array;
  public readonly hasSubwayStation: Uint8Array;
  public readonly hasRailCrossing: Uint8Array;
  public readonly hasOverpass: Uint8Array;
  public readonly historic: Uint8Array;
  public readonly roadWithin4: Uint8Array;

  // 6 string enums (0 = undefined, 1..N = interned code)
  public readonly structure: Uint16Array;
  public readonly zone: Uint16Array;
  public readonly missingUtility: Uint16Array;
  public readonly manualStopKind: Uint16Array;
  public readonly terrain: Uint16Array;
  public readonly resourceNode: Uint16Array;

  // 2 integer IDs (-2 = undefined, -1 = null, -3 = odd value in Map, >= 0 = value)
  public readonly ownerCivId: Int32Array;
  public readonly districtId: Int32Array;
  public readonly oddOwnerCivIds = new Map<number, number>();
  public readonly oddDistrictIds = new Map<number, number>();

  // 15 exact Float64 columns + presence bitmask (preserves -0, NaN, and undefined)
  public readonly numPresent: Uint32Array;
  public readonly elevation: Float64Array;
  public readonly buildProgress: Float64Array;
  public readonly trafficLoad: Float64Array;
  public readonly transitCoverage: Float64Array;
  public readonly educationAccess: Float64Array;
  public readonly landValue: Float64Array;
  public readonly pollution: Float64Array;
  public readonly fertility: Float64Array;
  public readonly moisture: Float64Array;
  public readonly wasteLoad: Float64Array;
  public readonly roadCondition: Float64Array;
  public readonly noiseLevel: Float64Array;
  public readonly level: Float64Array;
  public readonly blessedTimer: Float64Array;
  public readonly plagueTimer: Float64Array;

  constructor(width = MAP_SIZE, height = MAP_SIZE, opts?: { shared?: boolean }) {
    this.width = width;
    this.height = height;
    const len = width * height;
    this.length = len;
    const shared = Boolean(opts?.shared && typeof SharedArrayBuffer !== 'undefined');
    this.shared = shared;

    const u8 = () => new Uint8Array(allocBuffer(len, shared));
    const u16 = () => new Uint16Array(allocBuffer(len * 2, shared));
    const i32 = () => new Int32Array(allocBuffer(len * 4, shared));
    const u32 = () => new Uint32Array(allocBuffer(len * 4, shared));
    const f64 = () => new Float64Array(allocBuffer(len * 8, shared));

    this.powered = u8();
    this.watered = u8();
    this.roadConnected = u8();
    this.fireCoverage = u8();
    this.safetyCoverage = u8();
    this.sanitationCoverage = u8();
    this.recycleCoverage = u8();
    this.hasBusStop = u8();
    this.hasTourBusStop = u8();
    this.transferHub = u8();
    this.stockout = u8();
    this.waterPipe = u8();
    this.hasSubwayStation = u8();
    this.hasRailCrossing = u8();
    this.hasOverpass = u8();
    this.historic = u8();
    this.roadWithin4 = u8();

    this.structure = u16();
    this.zone = u16();
    this.missingUtility = u16();
    this.manualStopKind = u16();
    this.terrain = u16();
    this.resourceNode = u16();

    this.ownerCivId = i32();
    this.districtId = i32();
    this.ownerCivId.fill(INT_UNDEF);
    this.districtId.fill(INT_UNDEF);

    this.numPresent = u32();
    this.elevation = f64();
    this.buildProgress = f64();
    this.trafficLoad = f64();
    this.transitCoverage = f64();
    this.educationAccess = f64();
    this.landValue = f64();
    this.pollution = f64();
    this.fertility = f64();
    this.moisture = f64();
    this.wasteLoad = f64();
    this.roadCondition = f64();
    this.noiseLevel = f64();
    this.level = f64();
    this.blessedTimer = f64();
    this.plagueTimer = f64();
  }

  /** Packs all 40 hot fields from a plain `Tile[][]` grid into this store. */
  public syncFromGrid(tiles: Tile[][]): void {
    const h = this.height;
    const w = this.width;
    this.oddOwnerCivIds.clear();
    this.oddDistrictIds.clear();

    const sPow = this.powered;
    const sWat = this.watered;
    const sRd = this.roadConnected;
    const sFire = this.fireCoverage;
    const sSafe = this.safetyCoverage;
    const sSan = this.sanitationCoverage;
    const sRec = this.recycleCoverage;
    const sBus = this.hasBusStop;
    const sTour = this.hasTourBusStop;
    const sHub = this.transferHub;
    const sStk = this.stockout;
    const sPipe = this.waterPipe;
    const sSub = this.hasSubwayStation;
    const sRx = this.hasRailCrossing;
    const sOvp = this.hasOverpass;
    const sHist = this.historic;
    const sRw4 = this.roadWithin4;

    const sSt = this.structure;
    const sZn = this.zone;
    const sMu = this.missingUtility;
    const sMs = this.manualStopKind;
    const sTer = this.terrain;
    const sRes = this.resourceNode;

    const sOwn = this.ownerCivId;
    const sDst = this.districtId;
    const oddOwn = this.oddOwnerCivIds;
    const oddDst = this.oddDistrictIds;

    const sNumP = this.numPresent;
    const sEl = this.elevation;
    const sBp = this.buildProgress;
    const sTl = this.trafficLoad;
    const sTc = this.transitCoverage;
    const sEa = this.educationAccess;
    const sLv = this.landValue;
    const sPol = this.pollution;
    const sFrt = this.fertility;
    const sMst = this.moisture;
    const sWst = this.wasteLoad;
    const sRc = this.roadCondition;
    const sNl = this.noiseLevel;
    const sLvl = this.level;
    const sBt = this.blessedTimer;
    const sPt = this.plagueTimer;

    for (let y = 0; y < h; y++) {
      const row = tiles[y];
      const base = y * w;
      for (let x = 0; x < w; x++) {
        const t = row[x];
        const idx = base + x;

        sPow[idx] = t.powered === undefined ? 0 : t.powered ? 2 : 1;
        sWat[idx] = t.watered === undefined ? 0 : t.watered ? 2 : 1;
        sRd[idx] = t.roadConnected === undefined ? 0 : t.roadConnected ? 2 : 1;
        sFire[idx] = t.fireCoverage === undefined ? 0 : t.fireCoverage ? 2 : 1;
        sSafe[idx] = t.safetyCoverage === undefined ? 0 : t.safetyCoverage ? 2 : 1;
        sSan[idx] = t.sanitationCoverage === undefined ? 0 : t.sanitationCoverage ? 2 : 1;
        sRec[idx] = t.recycleCoverage === undefined ? 0 : t.recycleCoverage ? 2 : 1;
        sBus[idx] = t.hasBusStop === undefined ? 0 : t.hasBusStop ? 2 : 1;
        sTour[idx] = t.hasTourBusStop === undefined ? 0 : t.hasTourBusStop ? 2 : 1;
        sHub[idx] = t.transferHub === undefined ? 0 : t.transferHub ? 2 : 1;
        sStk[idx] = t.stockout === undefined ? 0 : t.stockout ? 2 : 1;
        sPipe[idx] = t.waterPipe === undefined ? 0 : t.waterPipe ? 2 : 1;
        sSub[idx] = t.hasSubwayStation === undefined ? 0 : t.hasSubwayStation ? 2 : 1;
        sRx[idx] = t.hasRailCrossing === undefined ? 0 : t.hasRailCrossing ? 2 : 1;
        sOvp[idx] = t.hasOverpass === undefined ? 0 : t.hasOverpass ? 2 : 1;
        sHist[idx] = t.historic === undefined ? 0 : t.historic ? 2 : 1;
        sRw4[idx] = t.roadWithin4 === undefined ? 0 : t.roadWithin4 ? 2 : 1;

        sSt[idx] = t.structure === undefined ? 0 : STRUCTURE_TABLE.intern(t.structure);
        sZn[idx] = t.zone === undefined ? 0 : ZONE_TABLE.intern(t.zone);
        sMu[idx] = t.missingUtility === undefined ? 0 : MISSING_UTILITY_TABLE.intern(t.missingUtility);
        sMs[idx] = t.manualStopKind === undefined ? 0 : MANUAL_STOP_TABLE.intern(t.manualStopKind);
        sTer[idx] = t.terrain === undefined ? 0 : TERRAIN_TABLE.intern(t.terrain);
        sRes[idx] = t.resourceNode === undefined ? 0 : RESOURCE_TABLE.intern(t.resourceNode);

        const ov = t.ownerCivId;
        if (ov === undefined) sOwn[idx] = INT_UNDEF;
        else if (ov === null) sOwn[idx] = INT_NULL;
        else if (typeof ov === 'number' && Number.isInteger(ov) && ov >= 0 && ov <= 0x7fffffff) sOwn[idx] = ov;
        else { sOwn[idx] = INT_ODD; oddOwn.set(idx, ov as number); }

        const dv = t.districtId;
        if (dv === undefined) sDst[idx] = INT_UNDEF;
        else if (dv === null) sDst[idx] = INT_NULL;
        else if (typeof dv === 'number' && Number.isInteger(dv) && dv >= 0 && dv <= 0x7fffffff) sDst[idx] = dv;
        else { sDst[idx] = INT_ODD; oddDst.set(idx, dv as number); }

        let mask = 0;
        if (t.elevation !== undefined) { mask |= NUM_BIT_ELEVATION; sEl[idx] = t.elevation; }
        if (t.buildProgress !== undefined) { mask |= NUM_BIT_BUILD_PROGRESS; sBp[idx] = t.buildProgress; }
        if (t.trafficLoad !== undefined) { mask |= NUM_BIT_TRAFFIC_LOAD; sTl[idx] = t.trafficLoad; }
        if (t.transitCoverage !== undefined) { mask |= NUM_BIT_TRANSIT_COVERAGE; sTc[idx] = t.transitCoverage; }
        if (t.educationAccess !== undefined) { mask |= NUM_BIT_EDUCATION_ACCESS; sEa[idx] = t.educationAccess; }
        if (t.landValue !== undefined) { mask |= NUM_BIT_LAND_VALUE; sLv[idx] = t.landValue; }
        if (t.pollution !== undefined) { mask |= NUM_BIT_POLLUTION; sPol[idx] = t.pollution; }
        if (t.fertility !== undefined) { mask |= NUM_BIT_FERTILITY; sFrt[idx] = t.fertility; }
        if (t.moisture !== undefined) { mask |= NUM_BIT_MOISTURE; sMst[idx] = t.moisture; }
        if (t.wasteLoad !== undefined) { mask |= NUM_BIT_WASTE_LOAD; sWst[idx] = t.wasteLoad; }
        if (t.roadCondition !== undefined) { mask |= NUM_BIT_ROAD_CONDITION; sRc[idx] = t.roadCondition; }
        if (t.noiseLevel !== undefined) { mask |= NUM_BIT_NOISE_LEVEL; sNl[idx] = t.noiseLevel; }
        if (t.level !== undefined) { mask |= NUM_BIT_LEVEL; sLvl[idx] = t.level; }
        if (t.blessedTimer !== undefined) { mask |= NUM_BIT_BLESSED_TIMER; sBt[idx] = t.blessedTimer; }
        if (t.plagueTimer !== undefined) { mask |= NUM_BIT_PLAGUE_TIMER; sPt[idx] = t.plagueTimer; }
        sNumP[idx] = mask;
      }
    }
  }

  /**
   * Scans all 40 contiguous typed-array columns against `prev` and returns the packed tile
   * indices (`y * width + x`) where at least one column differs (including `-0` vs `+0` and
   * `undefined` vs `0`). Designed to run off the main thread inside `SimWorkerEngine`.
   */
  public diffChangedIndices(prev: TileStore): Uint32Array {
    if (prev.length !== this.length) {
      throw new RangeError(`TileStore diff length mismatch: ${this.length} vs ${prev.length}`);
    }
    const len = this.length;
    const mark = new Uint8Array(len);

    for (let c = 0; c < UINT8_COLS.length; c++) {
      const k = UINT8_COLS[c];
      const a = this[k];
      const b = prev[k];
      for (let i = 0; i < len; i++) {
        if (a[i] !== b[i]) mark[i] = 1;
      }
    }
    for (let c = 0; c < UINT16_COLS.length; c++) {
      const k = UINT16_COLS[c];
      const a = this[k];
      const b = prev[k];
      for (let i = 0; i < len; i++) {
        if (a[i] !== b[i]) mark[i] = 1;
      }
    }
    for (let c = 0; c < INT32_COLS.length; c++) {
      const k = INT32_COLS[c];
      const a = this[k];
      const b = prev[k];
      const oddA = c === 0 ? this.oddOwnerCivIds : this.oddDistrictIds;
      const oddB = c === 0 ? prev.oddOwnerCivIds : prev.oddDistrictIds;
      for (let i = 0; i < len; i++) {
        const va = a[i];
        const vb = b[i];
        if (va !== vb || (va === INT_ODD && !Object.is(oddA.get(i), oddB.get(i)))) {
          mark[i] = 1;
        }
      }
    }
    const pA = this.numPresent;
    const pB = prev.numPresent;
    for (let i = 0; i < len; i++) {
      if (pA[i] !== pB[i]) mark[i] = 1;
    }
    for (let c = 0; c < FLOAT64_COLS.length; c++) {
      const k = FLOAT64_COLS[c];
      const bit = FLOAT64_BITS[c];
      const a = this[k];
      const b = prev[k];
      for (let i = 0; i < len; i++) {
        if ((pA[i] & bit) === 0 || (pB[i] & bit) === 0) continue;
        if (!Object.is(a[i], b[i])) mark[i] = 1;
      }
    }

    let count = 0;
    for (let i = 0; i < len; i++) if (mark[i]) count++;
    const out = new Uint32Array(count);
    let p = 0;
    for (let i = 0; i < len; i++) {
      if (mark[i]) out[p++] = i;
    }
    return out;
  }

  /** Writes one tile's 40 hot fields from this store back into a plain `Tile`. */
  private writeTileAt(t: Tile, idx: number): void {
    t.powered = this.powered[idx] === 0 ? undefined : this.powered[idx] === 2;
    t.watered = this.watered[idx] === 0 ? undefined : this.watered[idx] === 2;
    t.roadConnected = this.roadConnected[idx] === 0 ? undefined : this.roadConnected[idx] === 2;
    t.fireCoverage = this.fireCoverage[idx] === 0 ? undefined : this.fireCoverage[idx] === 2;
    t.safetyCoverage = this.safetyCoverage[idx] === 0 ? undefined : this.safetyCoverage[idx] === 2;
    t.sanitationCoverage = this.sanitationCoverage[idx] === 0 ? undefined : this.sanitationCoverage[idx] === 2;
    t.recycleCoverage = this.recycleCoverage[idx] === 0 ? undefined : this.recycleCoverage[idx] === 2;
    t.hasBusStop = this.hasBusStop[idx] === 0 ? undefined : this.hasBusStop[idx] === 2;
    t.hasTourBusStop = this.hasTourBusStop[idx] === 0 ? undefined : this.hasTourBusStop[idx] === 2;
    t.transferHub = this.transferHub[idx] === 0 ? undefined : this.transferHub[idx] === 2;
    t.stockout = this.stockout[idx] === 0 ? undefined : this.stockout[idx] === 2;
    t.waterPipe = this.waterPipe[idx] === 0 ? undefined : this.waterPipe[idx] === 2;
    t.hasSubwayStation = this.hasSubwayStation[idx] === 0 ? undefined : this.hasSubwayStation[idx] === 2;
    t.hasRailCrossing = this.hasRailCrossing[idx] === 0 ? undefined : this.hasRailCrossing[idx] === 2;
    t.hasOverpass = this.hasOverpass[idx] === 0 ? undefined : this.hasOverpass[idx] === 2;
    t.historic = this.historic[idx] === 0 ? undefined : this.historic[idx] === 2;
    t.roadWithin4 = this.roadWithin4[idx] === 0 ? undefined : this.roadWithin4[idx] === 2;

    t.structure = STRUCTURE_TABLE.decode(this.structure[idx]) as Tile['structure'];
    t.zone = ZONE_TABLE.decode(this.zone[idx]) as Tile['zone'];
    t.missingUtility = MISSING_UTILITY_TABLE.decode(this.missingUtility[idx]) as Tile['missingUtility'];
    t.manualStopKind = MANUAL_STOP_TABLE.decode(this.manualStopKind[idx]) as Tile['manualStopKind'];
    t.terrain = TERRAIN_TABLE.decode(this.terrain[idx]) as Tile['terrain'];
    t.resourceNode = RESOURCE_TABLE.decode(this.resourceNode[idx]) as Tile['resourceNode'];

    const ov = this.ownerCivId[idx];
    t.ownerCivId = (ov === INT_UNDEF ? undefined : ov === INT_NULL ? null : ov === INT_ODD ? this.oddOwnerCivIds.get(idx) : ov) as Tile['ownerCivId'];
    const dv = this.districtId[idx];
    t.districtId = (dv === INT_UNDEF ? undefined : dv === INT_NULL ? null : dv === INT_ODD ? this.oddDistrictIds.get(idx) : dv) as Tile['districtId'];

    const mask = this.numPresent[idx];
    t.elevation = ((mask & NUM_BIT_ELEVATION) === 0 ? undefined : this.elevation[idx]) as Tile['elevation'];
    t.buildProgress = ((mask & NUM_BIT_BUILD_PROGRESS) === 0 ? undefined : this.buildProgress[idx]) as Tile['buildProgress'];
    t.trafficLoad = ((mask & NUM_BIT_TRAFFIC_LOAD) === 0 ? undefined : this.trafficLoad[idx]) as Tile['trafficLoad'];
    t.transitCoverage = ((mask & NUM_BIT_TRANSIT_COVERAGE) === 0 ? undefined : this.transitCoverage[idx]) as Tile['transitCoverage'];
    t.educationAccess = ((mask & NUM_BIT_EDUCATION_ACCESS) === 0 ? undefined : this.educationAccess[idx]) as Tile['educationAccess'];
    t.landValue = ((mask & NUM_BIT_LAND_VALUE) === 0 ? undefined : this.landValue[idx]) as Tile['landValue'];
    t.pollution = ((mask & NUM_BIT_POLLUTION) === 0 ? undefined : this.pollution[idx]) as Tile['pollution'];
    t.fertility = ((mask & NUM_BIT_FERTILITY) === 0 ? undefined : this.fertility[idx]) as Tile['fertility'];
    t.moisture = ((mask & NUM_BIT_MOISTURE) === 0 ? undefined : this.moisture[idx]) as Tile['moisture'];
    t.wasteLoad = ((mask & NUM_BIT_WASTE_LOAD) === 0 ? undefined : this.wasteLoad[idx]) as Tile['wasteLoad'];
    t.roadCondition = ((mask & NUM_BIT_ROAD_CONDITION) === 0 ? undefined : this.roadCondition[idx]) as Tile['roadCondition'];
    t.noiseLevel = ((mask & NUM_BIT_NOISE_LEVEL) === 0 ? undefined : this.noiseLevel[idx]) as Tile['noiseLevel'];
    t.level = ((mask & NUM_BIT_LEVEL) === 0 ? undefined : this.level[idx]) as Tile['level'];
    t.blessedTimer = ((mask & NUM_BIT_BLESSED_TIMER) === 0 ? undefined : this.blessedTimer[idx]) as Tile['blessedTimer'];
    t.plagueTimer = ((mask & NUM_BIT_PLAGUE_TIMER) === 0 ? undefined : this.plagueTimer[idx]) as Tile['plagueTimer'];
  }

  /** Applies ONLY the changed packed tile indices back onto the main-thread `Tile[][]` grid. */
  public applyChangedIndicesToGrid(tiles: Tile[][], indices: Uint32Array): void {
    const w = this.width;
    for (let i = 0; i < indices.length; i++) {
      const idx = indices[i];
      const y = (idx / w) | 0;
      const x = idx - y * w;
      const t = tiles[y]?.[x];
      if (t) this.writeTileAt(t, idx);
    }
  }

  /** Writes all 40 hot columns back onto a `Tile[][]` grid. */
  public flushToGrid(tiles: Tile[][]): void {
    const h = this.height;
    const w = this.width;
    for (let y = 0; y < h; y++) {
      const row = tiles[y];
      const base = y * w;
      for (let x = 0; x < w; x++) {
        this.writeTileAt(row[x], base + x);
      }
    }
  }

  public copyFrom(src: TileStore): void {
    if (src.length !== this.length) {
      throw new RangeError(`TileStore length mismatch: ${this.length} vs ${src.length}`);
    }
    for (let i = 0; i < UINT8_COLS.length; i++) this[UINT8_COLS[i]].set(src[UINT8_COLS[i]]);
    for (let i = 0; i < UINT16_COLS.length; i++) this[UINT16_COLS[i]].set(src[UINT16_COLS[i]]);
    for (let i = 0; i < INT32_COLS.length; i++) this[INT32_COLS[i]].set(src[INT32_COLS[i]]);
    this.oddOwnerCivIds.clear();
    for (const [k, v] of src.oddOwnerCivIds) this.oddOwnerCivIds.set(k, v);
    this.oddDistrictIds.clear();
    for (const [k, v] of src.oddDistrictIds) this.oddDistrictIds.set(k, v);
    this.numPresent.set(src.numPresent);
    for (let i = 0; i < FLOAT64_COLS.length; i++) this[FLOAT64_COLS[i]].set(src[FLOAT64_COLS[i]]);
  }

  public exportBuffers(): { snapshot: TileStoreTransferSnapshot; transfer: ArrayBuffer[] } {
    const buffers: Record<string, ArrayBuffer> = {};
    const transfer: ArrayBuffer[] = [];
    const take = (name: string, view: Uint8Array | Uint16Array | Int32Array | Uint32Array | Float64Array) => {
      const copy = new ArrayBuffer(view.byteLength);
      new Uint8Array(copy).set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
      buffers[name] = copy;
      transfer.push(copy);
    };
    for (let i = 0; i < UINT8_COLS.length; i++) take(UINT8_COLS[i], this[UINT8_COLS[i]]);
    for (let i = 0; i < UINT16_COLS.length; i++) take(UINT16_COLS[i], this[UINT16_COLS[i]]);
    for (let i = 0; i < INT32_COLS.length; i++) take(INT32_COLS[i], this[INT32_COLS[i]]);
    take('numPresent', this.numPresent);
    for (let i = 0; i < FLOAT64_COLS.length; i++) take(FLOAT64_COLS[i], this[FLOAT64_COLS[i]]);
    return {
      snapshot: {
        width: this.width,
        height: this.height,
        enums: {
          structure: STRUCTURE_TABLE.snapshot(),
          zone: ZONE_TABLE.snapshot(),
          missingUtility: MISSING_UTILITY_TABLE.snapshot(),
          manualStopKind: MANUAL_STOP_TABLE.snapshot(),
          terrain: TERRAIN_TABLE.snapshot(),
          resourceNode: RESOURCE_TABLE.snapshot(),
        },
        oddOwnerCivIds: Array.from(this.oddOwnerCivIds.entries()),
        oddDistrictIds: Array.from(this.oddDistrictIds.entries()),
        buffers,
      },
      transfer,
    };
  }

  public importBuffers(snap: TileStoreTransferSnapshot): void {
    if (snap.width * snap.height !== this.length) {
      throw new RangeError(`TileStore import size mismatch: ${snap.width}x${snap.height} vs ${this.width}x${this.height}`);
    }
    const { buffers, enums } = snap;
    for (let i = 0; i < UINT8_COLS.length; i++) this[UINT8_COLS[i]].set(new Uint8Array(buffers[UINT8_COLS[i]]));
    for (let i = 0; i < UINT16_COLS.length; i++) this[UINT16_COLS[i]].set(new Uint16Array(buffers[UINT16_COLS[i]]));
    remapUint16(this.structure, STRUCTURE_TABLE, enums.structure);
    remapUint16(this.zone, ZONE_TABLE, enums.zone);
    remapUint16(this.missingUtility, MISSING_UTILITY_TABLE, enums.missingUtility);
    remapUint16(this.manualStopKind, MANUAL_STOP_TABLE, enums.manualStopKind);
    remapUint16(this.terrain, TERRAIN_TABLE, enums.terrain);
    remapUint16(this.resourceNode, RESOURCE_TABLE, enums.resourceNode);
    for (let i = 0; i < INT32_COLS.length; i++) this[INT32_COLS[i]].set(new Int32Array(buffers[INT32_COLS[i]]));
    this.oddOwnerCivIds.clear();
    for (let i = 0; i < snap.oddOwnerCivIds.length; i++) {
      this.oddOwnerCivIds.set(snap.oddOwnerCivIds[i][0], snap.oddOwnerCivIds[i][1]);
    }
    this.oddDistrictIds.clear();
    for (let i = 0; i < snap.oddDistrictIds.length; i++) {
      this.oddDistrictIds.set(snap.oddDistrictIds[i][0], snap.oddDistrictIds[i][1]);
    }
    this.numPresent.set(new Uint32Array(buffers.numPresent));
    for (let i = 0; i < FLOAT64_COLS.length; i++) this[FLOAT64_COLS[i]].set(new Float64Array(buffers[FLOAT64_COLS[i]]));
  }
}

/** Copies every canonical field (plus any unknown extra own keys) from `src` into an existing `dst` tile. */
export function copyTileInto(dst: Tile, src: Tile): Tile {
  const d = dst as unknown as Record<string, unknown>;
  const s = src as unknown as Record<string, unknown>;
  for (let i = 0; i < CANONICAL_TILE_KEYS.length; i++) {
    const k = CANONICAL_TILE_KEYS[i];
    d[k] = s[k];
  }
  const own = Object.keys(src);
  for (let i = 0; i < own.length; i++) {
    const k = own[i];
    if (!CANONICAL_KEY_SET.has(k) && !(k in d)) {
      d[k] = s[k];
    }
  }
  return dst;
}
