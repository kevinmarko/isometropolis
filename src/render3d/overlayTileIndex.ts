/**
 * A cached, incrementally maintained index of the tiles the Traffic and Gaps overlays care about, so those overlays
 * walk a few hundred road tiles instead of scanning all 65,536 tiles every time they rebuild.
 *
 * Each tile gets a class mask (`CLASS_*`): a road the traffic heatmap may paint, a tile cars / people can travel on
 * (dead-end test) and a building that needs road access (disconnected test). The mask only depends on the tile's own
 * fields, so it can be kept up to date from the world's dirty-tile stream (`WorldState.dirtyTileCoords`): a tile
 * that was not marked cannot have changed class, and a marked one is re-classified on its own.
 *
 * Why it cannot miss a change:
 *  - The stream is read only when it is provably complete: the list must start exactly where this index's last read
 *    ended (`dirtyTileSeqBase === endSeq`: the renderer trimmed precisely what was read), must not have overflowed and
 *    `renderFullDirtyVersion` must not have moved. Anything else (first use, another reader trimmed, a version bump
 *    with no new entries, a list the renderer has not trimmed since our last read - where a re-mark of a tile already
 *    listed would have been absorbed) takes the full path: re-classify every tile (about the cost of the old scan).
 *  - `epoch` bumps whenever geometry built from the network may have changed: a marked tile whose road / travel
 *    class changed, or that is a road / travel tile whose geometry fingerprint changed (every field except the ones
 *    that churn every tick - wear, era, moisture, power, pollution, noise, flow - and the loads, which the caller
 *    compares itself); a marked tile within `NEAR_RADIUS` tiles of a Gaps marker (the marker's ring samples terrain
 *    that depends on its 3x3 neighbours, see liveTileKey); and every full rescan. A marked tile that is not part of
 *    the network cannot move a road ribbon: a ribbon reads the tile itself, its 4 neighbours' road-ness (network tiles)
 *    and the terrain mesh (the caller compares `geoVersion`).
 *  - The caller keeps a periodic backstop (`rescan` every few seconds) for writers that skip `markTileDirty`.
 *
 * Lists come out in row-major order (y * MAP_SIZE + x ascending), the order the old whole-map scans emitted in, so
 * geometry built from them is vertex-for-vertex identical.
 */
import { MAP_SIZE, type StructureType, type Tile } from '../types.ts';
import { getMultiTileSize, isMultiTilePrimary } from '../sim/constants.ts';
import { isRoadPassable } from '../sim/maritime.ts';
import type { NetworkGaps, TileCoord } from '../sim/networkDiagnostics.ts';

/** The structures the traffic heatmap paints as roads (plus interchanges and highway decks, see classify). */
export const OVERLAY_ROAD_STRUCTURES = new Set<string>([
  'road',
  'bridge',
  'drawbridge',
  'roundabout',
  'toll_booth',
  'gate',
  'highway_ramp',
  'highway_interchange',
]);

/** Mirrors NON_BUILDING in sim/networkDiagnostics.ts (not exported there); a test compares against the real finders. */
const NON_BUILDING: ReadonlySet<StructureType> = new Set<StructureType>([
  'none',
  'ruins',
  'wall',
  'aqueduct',
  'canal',
  'park',
  'quay',
  'pedestrian_street',
  'rail_track',
  'rail_bridge',
  'sea_fort',
  'lighthouse',
]);

export const CLASS_ROAD = 1;
export const CLASS_TRAVEL = 2;
export const CLASS_BUILDING = 4;

/** Marked tiles within this Chebyshev distance of an `interest` tile (Gaps marker) bump `epoch`. */
export const NEAR_RADIUS = 2;

/** Tile fields that change on road tiles every few ticks without affecting any overlay geometry (loads are compared by the caller). */
const CHURN_FIELDS: ReadonlySet<string> = new Set([
  // wear, age and weather
  'hp',
  'maxHp',
  'structureEra',
  'moisture',
  'roadCondition',
  'blessedTimer',
  'plagueTimer',
  'onFire',
  'floodTimer',
  'blightLevel',
  'falloutUntil',
  // per-tick service, utility and city-score values
  'powered',
  'watered',
  'sewered',
  'missingUtility',
  'wasteLoad',
  'landfillFill',
  'waterContam',
  'crimeRisk',
  'fireCoverage',
  'safetyCoverage',
  'sanitationCoverage',
  'recycleCoverage',
  'educationAccess',
  'districtId',
  'retailStock',
  'stockout',
  'pollution',
  'landValue',
  'noiseLevel',
  'parkingOccupancyPct',
  'tollRevenue',
  // traffic: loads are compared by the caller (see DataOverlays3D.trafficSignature); the rest is not drawn
  'trafficLoad',
  'transitCoverage',
  'eventSurgeLoad',
  'bottleneckDelaySec',
  'dirFlow',
  'roadConnected',
]);

/** Tunnel interior road tile whose surface height follows the natural terrain flags of its 3x3 neighbourhood. */
function isTunnelInteriorRoad(t: Tile | undefined): boolean {
  return Boolean(t && (t.isTunnel || t.tunnelTube) && !t.tunnelTube?.isPortal && !t.elevatedDeck && t.zone === 'none');
}

/** Matches terrainField.ts `isNaturalTile` (minus the pad array, which TerrainMeshCache.blockStamp already covers). */
function isNaturalFlagsTile(t: Tile | undefined): number {
  if (!t) return 0;
  if (t.elevation === 0 && (t.terrain === 'water' || t.terrain === 'deep_water')) return 0;
  const sandBit = t.terrain === 'sand' ? 2 : 0;
  if (t.terrain === 'lava' || t.terrain === 'scorched') return sandBit;
  if (isTunnelInteriorRoad(t)) return 1 | sandBit;
  if (t.structure !== 'none' || t.zone !== 'none' || t.elevatedDeck || t.isTunnel || t.tunnelTube) return sandBit;
  return 1 | sandBit;
}

/** Packs the 2-bit (natural | sand) flags of the 3x3 neighbourhood around `(x, y)` (18 bits). */
function neighborNaturalKey(tiles: ReadonlyArray<ReadonlyArray<Tile>>, x: number, y: number): number {
  let key = 0;
  for (let dy = -1; dy <= 1; dy++) {
    const row = tiles[y + dy];
    for (let dx = -1; dx <= 1; dx++) {
      key = (key << 2) | isNaturalFlagsTile(row?.[x + dx]);
    }
  }
  return key;
}

/** Every field of the tile except the churners, as one string (nested objects as JSON). Equal strings = same geometry inputs. */
function geometryFingerprint(t: Tile, tiles?: ReadonlyArray<ReadonlyArray<Tile>>): string {
  let s = '';
  for (const k in t) {
    if (CHURN_FIELDS.has(k)) continue;
    const v = (t as unknown as Record<string, unknown>)[k];
    s += k + (typeof v === 'object' && v !== null ? JSON.stringify(v) : ':' + String(v)) + ';';
  }
  if (tiles && isTunnelInteriorRoad(t)) {
    s += 'nat:' + neighborNaturalKey(tiles, t.x, t.y) + ';';
  }
  return s;
}

const N = MAP_SIZE;

/** What the dirty stream needs to provide; `WorldState` satisfies it. */
export interface OverlayDirtySource {
  renderDirtyVersion: number;
  renderFullDirtyVersion: number;
  dirtyTileSeqBase: number;
  dirtyTileCoords: ReadonlyArray<number>;
  dirtyTileOverflow: boolean;
}

/** Anything a car or a pedestrian can travel along (same test as sim/networkDiagnostics.ts). */
export function isTravelTileLive(t: Tile | undefined): boolean {
  return Boolean(t) && (isRoadPassable(t) || t!.structure === 'pedestrian_street');
}

/** A building tile that needs road access (same test as sim/networkDiagnostics.ts). */
export function isBuildingTileLive(t: Tile): boolean {
  return t.structure !== undefined && !NON_BUILDING.has(t.structure) && !isRoadPassable(t) && t.ownerCivId !== null;
}

/** Class mask of one tile. The ROAD bit is a superset of "emits traffic geometry" (the emitter re-checks). */
export function classifyOverlayTile(t: Tile | undefined | null): number {
  if (!t) return 0;
  const s = t.structure;
  if (s === 'none' && !t.elevatedDeck && !t.tunnelTube) return 0;
  let m = 0;
  if (s === 'highway_interchange' || OVERLAY_ROAD_STRUCTURES.has(s) || t.elevatedDeck?.kind === 'highway') m |= CLASS_ROAD;
  const passable = isRoadPassable(t);
  if (passable || s === 'pedestrian_street') m |= CLASS_TRAVEL;
  if (s !== undefined && !NON_BUILDING.has(s) && !passable && t.ownerCivId !== null) m |= CLASS_BUILDING;
  return m;
}

export class OverlayTileIndex {
  /** Per tile class mask, `y * MAP_SIZE + x`. */
  public readonly mask = new Uint8Array(N * N);
  /** Extra tiles whose surroundings matter (the Gaps layer's markers); set by the caller, 0 / 1 per tile. */
  public interest: Uint8Array | null = null;
  /** Bumps whenever geometry near the network may have changed (see the file comment). */
  public epoch = 0;
  /** Counters for tests and tools. */
  public fullRescans = 0;
  public incrementalSyncs = 0;

  /** Fingerprint of every road / travel tile (see geometryFingerprint). */
  private readonly prints = new Map<number, string>();
  private tiles: Tile[][] | null = null;
  private unknown = true;
  private version = -1;
  private fullVer = -1;
  private endSeq = -1;
  private listsDirty = true;
  private _roads: Int32Array = new Int32Array(0);
  private _travel: Int32Array = new Int32Array(0);
  private _buildings: Int32Array = new Int32Array(0);

  public get roads(): Int32Array {
    this.ensureLists();
    return this._roads;
  }
  public get travel(): Int32Array {
    this.ensureLists();
    return this._travel;
  }
  public get buildings(): Int32Array {
    this.ensureLists();
    return this._buildings;
  }

  /** The dirty stream was not followed (overlay hidden, other readers): the next sync re-classifies every tile. */
  public markStale(): void {
    this.unknown = true;
  }

  /**
   * Re-classifies every tile (the full path). Bumps `epoch` (anything may have changed), unless `onlyIfChanged`: the
   * periodic safety net, which bumps only when a class or a road's geometry fingerprint really differs.
   */
  public rescan(tiles: Tile[][], onlyIfChanged = false): void {
    this.tiles = tiles;
    const mask = this.mask;
    const net = CLASS_ROAD | CLASS_TRAVEL;
    const oldPrints = onlyIfChanged ? new Map(this.prints) : null;
    this.prints.clear();
    let changed = false;
    let i = 0;
    for (let y = 0; y < N; y++) {
      const row = tiles[y];
      for (let x = 0; x < N; x++, i++) {
        const m = row ? classifyOverlayTile(row[x]) : 0;
        if (mask[i] !== m) {
          mask[i] = m;
          changed = true;
        }
        if ((m & net) !== 0) this.prints.set(i, geometryFingerprint(row[x], tiles));
      }
    }
    if (changed) this.listsDirty = true;
    let bump = !onlyIfChanged || changed || oldPrints!.size !== this.prints.size;
    if (!bump) for (const [p, fp] of this.prints) if (oldPrints!.get(p) !== fp) { bump = true; break; }
    if (bump) this.epoch++;
    this.fullRescans++;
    this.unknown = false;
  }

  /** Follow the dirty stream; call once per frame while an overlay that uses the index is shown, before the renderer trims. */
  public sync(tiles: Tile[][], src: OverlayDirtySource): void {
    if (tiles !== this.tiles || this.unknown) {
      this.rescan(tiles);
      this.record(src);
      return;
    }
    if (src.renderDirtyVersion === this.version && src.renderFullDirtyVersion === this.fullVer) return;
    const list = src.dirtyTileCoords;
    const len = list.length;
    const exact =
      src.dirtyTileSeqBase === this.endSeq && len > 0 && len < 512 && !src.dirtyTileOverflow && src.renderFullDirtyVersion === this.fullVer;
    if (exact) {
      this.applyEntries(tiles, list, len);
      this.incrementalSyncs++;
    } else {
      this.rescan(tiles);
    }
    this.record(src);
  }

  private record(src: OverlayDirtySource): void {
    this.version = src.renderDirtyVersion;
    this.fullVer = src.renderFullDirtyVersion;
    this.endSeq = src.dirtyTileSeqBase + src.dirtyTileCoords.length;
  }

  private applyEntries(tiles: Tile[][], list: ReadonlyArray<number>, len: number): void {
    const mask = this.mask;
    const net = CLASS_ROAD | CLASS_TRAVEL;
    let bump = false;
    for (let k = 0; k < len; k++) {
      const p = list[k];
      const y = (p / N) | 0;
      const x = p - y * N;
      const old = mask[p];
      const t = tiles[y]?.[x];
      const nw = classifyOverlayTile(t);
      if (old !== nw) {
        mask[p] = nw;
        this.listsDirty = true;
      }
      // Keep the fingerprints current even once this batch is known to bump.
      let print = false;
      if ((nw & net) !== 0) {
        const fp = geometryFingerprint(t!, tiles);
        if (this.prints.get(p) !== fp) {
          this.prints.set(p, fp);
          print = true;
        }
      } else if ((old & net) !== 0) {
        this.prints.delete(p);
      }
      // Natural-flag flips (e.g. grass <-> park or zone) change tunnel-interior road terrain without changing isPad/elevation.
      for (let ny = Math.max(0, y - 1); ny <= Math.min(N - 1, y + 1); ny++) {
        for (let nx = Math.max(0, x - 1); nx <= Math.min(N - 1, x + 1); nx++) {
          if (nx === x && ny === y) continue;
          const np = ny * N + nx;
          if ((mask[np] & net) === 0) continue;
          const nt = tiles[ny]?.[nx];
          if (!isTunnelInteriorRoad(nt)) continue;
          const nfp = geometryFingerprint(nt!, tiles);
          if (this.prints.get(np) !== nfp) {
            this.prints.set(np, nfp);
            print = true;
          }
        }
      }
      if (bump) continue;
      if (print || ((old ^ nw) & net) !== 0 || this.near(x, y)) bump = true;
    }
    if (bump) this.epoch++;
  }

  /** True when an `interest` tile lies within NEAR_RADIUS of (x, y), itself included. */
  private near(x: number, y: number): boolean {
    const interest = this.interest;
    if (interest === null) return false;
    const y0 = Math.max(0, y - NEAR_RADIUS);
    const y1 = Math.min(N - 1, y + NEAR_RADIUS);
    const x0 = Math.max(0, x - NEAR_RADIUS);
    const x1 = Math.min(N - 1, x + NEAR_RADIUS);
    for (let yy = y0; yy <= y1; yy++) {
      for (let xx = x0; xx <= x1; xx++) {
        if (interest[yy * N + xx] !== 0) return true;
      }
    }
    return false;
  }

  private ensureLists(): void {
    if (!this.listsDirty) return;
    const mask = this.mask;
    let nr = 0;
    let nt = 0;
    let nb = 0;
    for (let i = 0; i < mask.length; i++) {
      const m = mask[i];
      if (m === 0) continue;
      if (m & CLASS_ROAD) nr++;
      if (m & CLASS_TRAVEL) nt++;
      if (m & CLASS_BUILDING) nb++;
    }
    const roads = new Int32Array(nr);
    const travel = new Int32Array(nt);
    const buildings = new Int32Array(nb);
    nr = nt = nb = 0;
    for (let i = 0; i < mask.length; i++) {
      const m = mask[i];
      if (m === 0) continue;
      if (m & CLASS_ROAD) roads[nr++] = i;
      if (m & CLASS_TRAVEL) travel[nt++] = i;
      if (m & CLASS_BUILDING) buildings[nb++] = i;
    }
    this._roads = roads;
    this._travel = travel;
    this._buildings = buildings;
    this.listsDirty = false;
  }
}

// ------------------------------------------------------------------------------------------ Gaps, list based
type Grid = ReadonlyArray<ReadonlyArray<Tile>>;

const ORTHO: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
const DIAG: ReadonlyArray<readonly [number, number, number, number]> = [
  [1, -1, 1, 4],
  [1, 1, 2, 8],
  [-1, 1, 4, 1],
  [-1, -1, 8, 2],
];
/** Same constant as networkDiagnostics.ts DISCONNECTED_MIN_PROGRESS. */
const DISCONNECTED_MIN_PROGRESS = 40;

/** `findDeadEnds` over a cached list of travel tiles (row-major), same result and order as the whole-map scan. */
export function findDeadEndsIndexed(tiles: Grid, travel: ArrayLike<number>): TileCoord[] {
  const out: TileCoord[] = [];
  for (let k = 0; k < travel.length; k++) {
    const p = travel[k];
    const y = (p / N) | 0;
    const x = p - y * N;
    if (y < 1 || y >= N - 1 || x < 1 || x >= N - 1) continue;
    const t = tiles[y]?.[x];
    if (!t || !isTravelTileLive(t) || t.buildProgress < 100) continue;
    let n = 0;
    for (const [dx, dy] of ORTHO) if (isTravelTileLive(tiles[y + dy]?.[x + dx])) n++;
    if (n <= 1) {
      const selfDiag = t.diagEdges ?? 0;
      for (const [dx, dy, bit, opp] of DIAG) {
        const nt = tiles[y + dy]?.[x + dx];
        if (isTravelTileLive(nt) && ((selfDiag & bit) !== 0 || ((nt!.diagEdges ?? 0) & opp) !== 0)) n++;
      }
    }
    if (n === 1) out.push({ x, y });
  }
  return out;
}

function footprintTouchesConnectedRoad(tiles: Grid, x0: number, y0: number, w: number, h: number): boolean {
  for (let y = y0 - 1; y <= y0 + h; y++) {
    for (let x = x0 - 1; x <= x0 + w; x++) {
      const t = tiles[y]?.[x];
      if (!t) continue;
      const inside = x >= x0 && x < x0 + w && y >= y0 && y < y0 + h;
      if (!inside && (x < x0 || x >= x0 + w) && (y < y0 || y >= y0 + h)) continue; // corners touch nothing
      if (t.roadConnected && (isRoadPassable(t) || inside)) return true;
    }
  }
  return false;
}

/** `findDisconnectedBuildings` over a cached list of building tiles (row-major). */
export function findDisconnectedIndexed(tiles: Grid, buildings: ArrayLike<number>): TileCoord[] {
  const out: TileCoord[] = [];
  for (let k = 0; k < buildings.length; k++) {
    const p = buildings[k];
    const y = (p / N) | 0;
    const x = p - y * N;
    const t = tiles[y]?.[x];
    if (!t || !isBuildingTileLive(t) || t.buildProgress < DISCONNECTED_MIN_PROGRESS) continue;
    if (t.multiTileOrigin && !isMultiTilePrimary(t)) continue;
    const size = t.multiTileOrigin ? getMultiTileSize(t) : { w: 1, h: 1 };
    if (footprintTouchesConnectedRoad(tiles, x, y, size.w, size.h)) continue;
    out.push({ x, y });
  }
  return out;
}

/** `findNetworkGaps` from the index's lists. */
export function findNetworkGapsIndexed(tiles: Grid, index: OverlayTileIndex): NetworkGaps {
  return { deadEnds: findDeadEndsIndexed(tiles, index.travel), disconnected: findDisconnectedIndexed(tiles, index.buildings) };
}
