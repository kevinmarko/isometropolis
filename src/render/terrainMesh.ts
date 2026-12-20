import {
  CameraRotation,
  MAP_SIZE,
  StructureType,
  Tile,
} from '../types.ts';
import { RailGrader, railGradeTileKey } from './railGrade.ts';

export interface ViewTileCorners {
  hN: number;
  hE: number;
  hS: number;
  hW: number;
  planar: boolean;
  maxDelta: number;
}

const NON_PAD_STRUCTURES = new Set<StructureType>([
  'none',
  'road',
  'bridge',
  'rail_track',
  'rail_bridge',
  'canal',
  'aqueduct',
  'pedestrian_street',
]);

/** Tile-block size (log2) of the per-block height-field stamps. */
export const GEO_BLOCK_SHIFT = 4;
export const GEO_BLOCKS = Math.ceil(MAP_SIZE / (1 << GEO_BLOCK_SHIFT));
/**
 * Tiles around an edited tile whose surface can change: an edit moves the 4 corner vertices, and a tile's smooth
 * field reads vertices tx-2..tx+3 (render3d/smoothField.ts), so tx-3..tx+3. One spare tile.
 */
const GEO_EDIT_RADIUS = 4;
/** Shore field reach (SDF radius 7 + 2 blur passes = 9 tiles, same as SHORE_HALO) plus the bilinear tap and a spare. */
const GEO_WATER_RADIUS = 12;
/** Chunk size of the 3D renderer (render3d/coords3d.ts CHUNK) and the vertex reach of a chunk build past its edge. */
const CHUNK_TILES = 16;
const CHUNK_VERTEX_REACH = 3;

export class TerrainMeshCache {
  public readonly size = MAP_SIZE;
  public readonly stride = MAP_SIZE + 1;
  public readonly vertexH = new Float32Array((MAP_SIZE + 1) * (MAP_SIZE + 1));
  public readonly vertexDepth = new Float32Array((MAP_SIZE + 1) * (MAP_SIZE + 1));
  public readonly shoreDist = new Uint8Array(MAP_SIZE * MAP_SIZE);
  public readonly isPad = new Uint8Array(MAP_SIZE * MAP_SIZE);
  private readonly padElev = new Float32Array(MAP_SIZE * MAP_SIZE);
  private readonly bfsQx = new Int16Array(MAP_SIZE * MAP_SIZE);
  private readonly bfsQy = new Int16Array(MAP_SIZE * MAP_SIZE);
  private readonly tileGeoKey = new Int32Array(MAP_SIZE * MAP_SIZE);
  private readonly tileWaterKey = new Uint8Array(MAP_SIZE * MAP_SIZE);
  /** Per-tile rail grading inputs (railGrade.ts railGradeTileKey). */
  private readonly tileRailKey = new Int32Array(MAP_SIZE * MAP_SIZE);
  /** Ground-rail grading of the corridor vertices (railGrade.ts). */
  private readonly railGrader = new RailGrader();
  /** vertexH of the previous build, and its grading offsets (graded - natural), to find far-reaching grade changes. */
  private readonly prevVertexH = new Float32Array((MAP_SIZE + 1) * (MAP_SIZE + 1));
  private readonly gradeOffset = new Float32Array((MAP_SIZE + 1) * (MAP_SIZE + 1));
  private readonly naturalVertexH = new Float32Array((MAP_SIZE + 1) * (MAP_SIZE + 1));
  private hasNaturalVertexH = false;
  private hadGrade = false;
  /** Render chunks (cy * chunksPerSide + cx) whose vertices the rail grading moved; see takeGradeDirtyChunks. */
  private readonly gradeDirtyChunks = new Set<number>();
  private waterDirty = true;
  public builtVersion = -1;
  private lastTilesRef: Tile[][] | null = null;
  private lastFullDirtyVersion = -1;
  private lastDirtyArrLen = 0;
  private lastDirtySeqBase: number | undefined = undefined;
  /**
   * Bumps whenever the height field (vertexH / isPad) actually changes. `builtVersion` follows renderDirtyVersion,
   * which also bumps on every sim tick, so caches of derived heights key on this instead.
   */
  public geoVersion = 0;
  /**
   * What the last `rebuildIfNeeded` call scanned: nothing (already up to date), only the dirty tiles, or every tile of
   * the map. A diagnostic for tests: a road commit should never need the whole-map scan (r2RoadLatency).
   */
  public lastScan: 'none' | 'dirty-tiles' | 'whole-map' = 'none';
  /**
   * Per 16x16 block: the `geoVersion` at which a height-field edit last reached the block (the edit's own block
   * plus every block within its influence radius). Caches of derived heights compare their stored stamp with the
   * block's, so an edit only invalidates its neighbourhood instead of the whole map. See `markGeoDirty`.
   */
  public readonly blockStamp = new Uint32Array(GEO_BLOCKS * GEO_BLOCKS);

  /** Stamp the blocks overlapping tiles [x-r, x+r] x [y-r, y+r] with the geoVersion this rebuild will produce. */
  private markGeoDirty(x: number, y: number, r: number, stamp = this.geoVersion + 1): void {
    const bx0 = Math.max(0, (x - r) >> GEO_BLOCK_SHIFT);
    const bx1 = Math.min(GEO_BLOCKS - 1, (x + r) >> GEO_BLOCK_SHIFT);
    const by0 = Math.max(0, (y - r) >> GEO_BLOCK_SHIFT);
    const by1 = Math.min(GEO_BLOCKS - 1, (y + r) >> GEO_BLOCK_SHIFT);
    for (let by = by0; by <= by1; by++) for (let bx = bx0; bx <= bx1; bx++) this.blockStamp[by * GEO_BLOCKS + bx] = stamp;
  }

  public invalidate(): void {
    this.builtVersion = -1;
    this.waterDirty = true;
    this.hasNaturalVertexH = false;
    this.lastTilesRef = null;
    this.lastFullDirtyVersion = -1;
    this.lastDirtyArrLen = 0;
    this.lastDirtySeqBase = undefined;
  }

  private computeVertexH(tiles: Tile[][], vx: number, vy: number): number {
    const N = this.size;
    const padElev = this.padElev;
    let sum = 0;
    let cnt = 0;
    let hasWater = false;
    let padSum = 0;
    let padCnt = 0;
    let minE = 99;
    let maxE = -99;

    for (let dy = -1; dy <= 0; dy++) {
      const ty = vy + dy;
      if (ty < 0 || ty >= N) continue;
      const row = tiles[ty];
      if (!row) continue;
      for (let dx = -1; dx <= 0; dx++) {
        const tx = vx + dx;
        if (tx < 0 || tx >= N) continue;
        const t = row[tx];
        if (!t) continue;
        const idx = ty * N + tx;
        if (this.isPad[idx] === 1) {
          padSum += padElev[idx];
          padCnt++;
        }
        if ((t.terrain === 'water' || t.terrain === 'deep_water') && t.elevation === 0) {
          hasWater = true;
        }
        if (t.elevation < minE) minE = t.elevation;
        if (t.elevation > maxE) maxE = t.elevation;
        sum += t.elevation;
        cnt++;
      }
    }

    if (padCnt > 0) return padSum / padCnt;
    if (hasWater) return 0;
    if (cnt > 0) return maxE - minE >= 2.2 ? maxE - 0.15 : sum / cnt;
    return 0;
  }

  private checkTileKeys(
    tiles: Tile[][],
    x: number,
    y: number,
    isInitial: boolean,
    state: {
      geoChanged: boolean;
      waterChanged: boolean;
      railChanged: boolean;
      minX: number;
      maxX: number;
      minY: number;
      maxY: number;
    }
  ): void {
    const N = this.size;
    const t = tiles[y]?.[x];
    if (!t) return;
    const idx = y * N + x;
    const isPadFlag = NON_PAD_STRUCTURES.has(t.structure) ? 0 : 1;
    const ox = isPadFlag ? (t.multiTileOrigin?.x ?? x) : 0;
    const oy = isPadFlag ? (t.multiTileOrigin?.y ?? y) : 0;
    const isWater = t.terrain === 'water' || t.terrain === 'deep_water' ? 1 : 0;
    const wKey = t.elevation === 0 && isWater ? 1 : 0;
    const gKey =
      ((t.elevation & 0xf) << 20) |
      (isWater << 19) |
      (isPadFlag << 18) |
      ((ox & 0xff) << 9) |
      (oy & 0xff);
    const newPadElev = isPadFlag ? (tiles[oy]?.[ox]?.elevation ?? t.elevation) : 0;
    if (gKey !== this.tileGeoKey[idx] || newPadElev !== this.padElev[idx]) {
      this.tileGeoKey[idx] = gKey;
      state.geoChanged = true;
      if (!isInitial) {
        this.markGeoDirty(x, y, GEO_EDIT_RADIUS);
        if (x < state.minX) state.minX = x;
        if (x > state.maxX) state.maxX = x;
        if (y < state.minY) state.minY = y;
        if (y > state.maxY) state.maxY = y;
      }
    }
    const rKey = railGradeTileKey(t);
    if (rKey !== this.tileRailKey[idx]) {
      this.tileRailKey[idx] = rKey;
      state.geoChanged = true;
      state.railChanged = true;
      if (!isInitial) {
        this.markGeoDirty(x, y, GEO_EDIT_RADIUS);
        if (x < state.minX) state.minX = x;
        if (x > state.maxX) state.maxX = x;
        if (y < state.minY) state.minY = y;
        if (y > state.maxY) state.maxY = y;
      }
    }
    if (wKey !== this.tileWaterKey[idx]) {
      this.tileWaterKey[idx] = wKey;
      state.waterChanged = true;
      if (!isInitial) this.markGeoDirty(x, y, GEO_WATER_RADIUS);
    }
    this.isPad[idx] = isPadFlag;
    this.padElev[idx] = newPadElev;
  }

  private hasGradeInfluenceNearBox(minX: number, maxX: number, minY: number, maxY: number): boolean {
    if (!this.hadGrade) return false;
    const N = this.size;
    const S = this.stride;
    const vx0 = Math.max(0, minX - 1);
    const vx1 = Math.min(N, maxX + 2);
    const vy0 = Math.max(0, minY - 1);
    const vy1 = Math.min(N, maxY + 2);
    for (let vy = vy0; vy <= vy1; vy++) {
      for (let vx = vx0; vx <= vx1; vx++) {
        if (this.gradeOffset[vy * S + vx] !== 0) return true;
      }
    }
    const tx0 = Math.max(0, minX - 1);
    const tx1 = Math.min(N - 1, maxX + 1);
    const ty0 = Math.max(0, minY - 1);
    const ty1 = Math.min(N - 1, maxY + 1);
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (this.tileRailKey[ty * N + tx] !== 0) return true;
      }
    }
    return false;
  }

  public rebuildIfNeeded(
    tiles: Tile[][],
    dirtyVersion: number,
    dirtyCoords?: ReadonlyArray<number>,
    dirtyOverflow?: boolean,
    fullDirtyVersion?: number,
    dirtySeqBase?: number
  ): void {
    if (this.builtVersion === dirtyVersion && this.builtVersion >= 0) {
      this.lastScan = 'none';
      return;
    }
    const isInitial = this.builtVersion < 0;
    this.builtVersion = dirtyVersion;

    const N = this.size;
    const S = this.stride;
    const base = dirtySeqBase ?? 0;
    const prevBase = this.lastDirtySeqBase ?? base;
    const fullVer = fullDirtyVersion ?? 0;
    let scanStart = -1;
    if (
      dirtyCoords !== undefined &&
      !isInitial &&
      !this.waterDirty &&
      tiles === this.lastTilesRef &&
      !dirtyOverflow &&
      fullVer === this.lastFullDirtyVersion
    ) {
      if (base === prevBase) {
        if (dirtyCoords.length > this.lastDirtyArrLen) scanStart = this.lastDirtyArrLen;
        else if (dirtyCoords.length === this.lastDirtyArrLen && dirtyCoords.length > 0) scanStart = 0;
      } else if (prevBase + this.lastDirtyArrLen === base && dirtyCoords.length > 0) {
        scanStart = 0;
      }
    }
    this.lastTilesRef = tiles;
    this.lastFullDirtyVersion = fullVer;
    this.lastDirtyArrLen = dirtyCoords ? dirtyCoords.length : 0;
    this.lastDirtySeqBase = dirtyCoords ? base : undefined;

    // 1. Identify flattened building pads and check if terrain/pad/water geometry actually changed
    const scanState = {
      geoChanged: isInitial,
      waterChanged: isInitial || this.waterDirty,
      railChanged: false,
      minX: N,
      maxX: -1,
      minY: N,
      maxY: -1,
    };

    this.lastScan = scanStart >= 0 && dirtyCoords ? 'dirty-tiles' : 'whole-map';
    if (scanStart >= 0 && dirtyCoords) {
      const coords: ReadonlyArray<number> = dirtyCoords;
      for (let i = scanStart; i < coords.length; i++) {
        const packed: number = coords[i];
        const tx = packed % N;
        const ty = (packed / N) | 0;
        if (tx < 0 || ty < 0 || tx >= N || ty >= N) continue;
        this.checkTileKeys(tiles, tx, ty, false, scanState);
        const t = tiles[ty]?.[tx];
        if (t && (t.multiTileOrigin || t.multiTileSize)) {
          const ox = t.multiTileOrigin?.x ?? tx;
          const oy = t.multiTileOrigin?.y ?? ty;
          const origin = tiles[oy]?.[ox] ?? t;
          const sz = origin.multiTileSize ?? t.multiTileSize;
          if (sz && (sz.w > 1 || sz.h > 1)) {
            for (let dy = 0; dy < sz.h; dy++) {
              for (let dx = 0; dx < sz.w; dx++) {
                const fx = ox + dx;
                const fy = oy + dy;
                if (fx === tx && fy === ty) continue;
                if (fx >= 0 && fy >= 0 && fx < N && fy < N) {
                  this.checkTileKeys(tiles, fx, fy, false, scanState);
                }
              }
            }
          }
        }
      }
    } else {
      const padElev = this.padElev;
      for (let y = 0; y < N; y++) {
        const row = tiles[y];
        if (!row) continue;
        const rowBase = y * N;
        for (let x = 0; x < N; x++) {
          const t = row[x];
          if (!t) continue;
          const idx = rowBase + x;
          const isPadFlag = NON_PAD_STRUCTURES.has(t.structure) ? 0 : 1;
          const ox = isPadFlag ? (t.multiTileOrigin?.x ?? x) : 0;
          const oy = isPadFlag ? (t.multiTileOrigin?.y ?? y) : 0;
          const isWater = t.terrain === 'water' || t.terrain === 'deep_water' ? 1 : 0;
          const wKey = t.elevation === 0 && isWater ? 1 : 0;
          const gKey =
            ((t.elevation & 0xf) << 20) |
            (isWater << 19) |
            (isPadFlag << 18) |
            ((ox & 0xff) << 9) |
            (oy & 0xff);
          const newPadElev = isPadFlag ? (tiles[oy]?.[ox]?.elevation ?? t.elevation) : 0;
          if (gKey !== this.tileGeoKey[idx] || newPadElev !== padElev[idx]) {
            this.tileGeoKey[idx] = gKey;
            scanState.geoChanged = true;
            if (!isInitial) {
              this.markGeoDirty(x, y, GEO_EDIT_RADIUS);
              if (x < scanState.minX) scanState.minX = x;
              if (x > scanState.maxX) scanState.maxX = x;
              if (y < scanState.minY) scanState.minY = y;
              if (y > scanState.maxY) scanState.maxY = y;
            }
          }
          const rKey = railGradeTileKey(t);
          if (rKey !== this.tileRailKey[idx]) {
            this.tileRailKey[idx] = rKey;
            scanState.geoChanged = true;
            scanState.railChanged = true;
            if (!isInitial) {
              this.markGeoDirty(x, y, GEO_EDIT_RADIUS);
              if (x < scanState.minX) scanState.minX = x;
              if (x > scanState.maxX) scanState.maxX = x;
              if (y < scanState.minY) scanState.minY = y;
              if (y > scanState.maxY) scanState.maxY = y;
            }
          }
          if (wKey !== this.tileWaterKey[idx]) {
            this.tileWaterKey[idx] = wKey;
            scanState.waterChanged = true;
            if (!isInitial) this.markGeoDirty(x, y, GEO_WATER_RADIUS);
          }
          this.isPad[idx] = isPadFlag;
          padElev[idx] = newPadElev;
        }
      }
    }

    if (!scanState.geoChanged) return;
    // A first build, or invalidate() (builtVersion -1), has no per-tile baseline: everything is new.
    if (isInitial) this.blockStamp.fill(this.geoVersion + 1);
    this.geoVersion++;

    const rebuildAllNatural = isInitial || !this.hasNaturalVertexH;
    // Fast local heightfield update when only non-water, non-rail pads/elevations changed away from graded rail.
    if (
      !rebuildAllNatural &&
      !scanState.waterChanged &&
      !scanState.railChanged &&
      scanState.maxX >= scanState.minX &&
      !this.hasGradeInfluenceNearBox(scanState.minX, scanState.maxX, scanState.minY, scanState.maxY)
    ) {
      const vx0 = Math.max(0, scanState.minX);
      const vx1 = Math.min(N, scanState.maxX + 1);
      const vy0 = Math.max(0, scanState.minY);
      const vy1 = Math.min(N, scanState.maxY + 1);
      for (let vy = vy0; vy <= vy1; vy++) {
        for (let vx = vx0; vx <= vx1; vx++) {
          const h = this.computeVertexH(tiles, vx, vy);
          const v = vy * S + vx;
          this.naturalVertexH[v] = h;
          this.vertexH[v] = h;
          this.prevVertexH[v] = h;
        }
      }
      return;
    }

    // 2. Derive continuous vertex heightfield (257x257)
    this.prevVertexH.set(this.vertexH);
    if (rebuildAllNatural) {
      for (let vy = 0; vy <= N; vy++) {
        for (let vx = 0; vx <= N; vx++) {
          this.naturalVertexH[vy * S + vx] = this.computeVertexH(tiles, vx, vy);
        }
      }
      this.hasNaturalVertexH = true;
    } else if (scanState.maxX >= scanState.minX) {
      const vx0 = Math.max(0, scanState.minX);
      const vx1 = Math.min(N, scanState.maxX + 1);
      const vy0 = Math.max(0, scanState.minY);
      const vy1 = Math.min(N, scanState.maxY + 1);
      for (let vy = vy0; vy <= vy1; vy++) {
        for (let vx = vx0; vx <= vx1; vx++) {
          this.naturalVertexH[vy * S + vx] = this.computeVertexH(tiles, vx, vy);
        }
      }
    }
    this.vertexH.set(this.naturalVertexH);
    this.applyRailGrade(tiles, isInitial);

    if (!scanState.waterChanged) return;
    this.waterDirty = false;

    // 3. Multi-source BFS for bathymetric shoreline distance
    this.shoreDist.fill(255);
    const qx = this.bfsQx;
    const qy = this.bfsQy;
    let head = 0;
    let tail = 0;
    for (let y = 0; y < N; y++) {
      const row = tiles[y];
      if (!row) continue;
      for (let x = 0; x < N; x++) {
        const t = row[x];
        if (!t || (t.terrain !== 'water' && t.terrain !== 'deep_water') || t.elevation > 0) {
          this.shoreDist[y * N + x] = 0;
          qx[tail] = x;
          qy[tail] = y;
          tail++;
        }
      }
    }
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    while (head < tail) {
      const cx = qx[head];
      const cy = qy[head];
      head++;
      const dNext = this.shoreDist[cy * N + cx] + 1;
      if (dNext > 5) continue;
      for (let i = 0; i < 4; i++) {
        const nx = cx + dirs[i][0];
        const ny = cy + dirs[i][1];
        if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
        const nIdx = ny * N + nx;
        if (dNext < this.shoreDist[nIdx]) {
          this.shoreDist[nIdx] = dNext;
          qx[tail] = nx;
          qy[tail] = ny;
          tail++;
        }
      }
    }

    // 4. Smooth vertex water depth field (0 at shoreline -> 1..4+ offshore)
    for (let vy = 0; vy <= N; vy++) {
      for (let vx = 0; vx <= N; vx++) {
        let dSum = 0;
        let dCnt = 0;
        let touchesLand = false;
        for (let dy = -1; dy <= 0; dy++) {
          const ty = vy + dy;
          if (ty < 0 || ty >= N) continue;
          const row = tiles[ty];
          if (!row) continue;
          for (let dx = -1; dx <= 0; dx++) {
            const tx = vx + dx;
            if (tx < 0 || tx >= N) continue;
            const sd = this.shoreDist[ty * N + tx];
            if (sd === 0) touchesLand = true;
            dSum += sd >= 255 ? 4.5 : sd;
            dCnt++;
          }
        }
        this.vertexDepth[vy * S + vx] = touchesLand ? Math.min(0.4, dCnt > 0 ? dSum / dCnt : 0) : dCnt > 0 ? dSum / dCnt : 3;
      }
    }
  }

  /**
   * 2b. Grade the ground rail corridor (railGrade.ts). A rail edit moves heights along the line, further than the
   * per-tile edit radius: every vertex whose graded height changed stamps its own neighbourhood, and the render
   * chunks reading it are queued for takeGradeDirtyChunks (their tile signatures do not see the change).
   */
  private applyRailGrade(tiles: Tile[][], isInitial: boolean): void {
    const S = this.stride;
    const N = this.size;
    const vh = this.vertexH;
    const off = this.gradeOffset;
    const nat = this.naturalVertexH;
    const has = this.railGrader.apply(tiles, vh, this.isPad);
    if (!has && !this.hadGrade) return; // no rail now or before: every offset is 0
    this.hadGrade = has;
    const chunksPerSide = Math.ceil(N / CHUNK_TILES);
    for (let vy = 0; vy <= N; vy++) {
      for (let vx = 0; vx <= N; vx++) {
        const v = vy * S + vx;
        const newOff = vh[v] - nat[v];
        const oldOff = off[v];
        off[v] = newOff;
        if (isInitial) continue;
        if (Math.abs(vh[v] - this.prevVertexH[v]) < 1e-3) continue;
        if (newOff === 0 && oldOff === 0) continue; // natural change: the tile edit's own radius covers it
        // geoVersion was already bumped for this rebuild
        this.markGeoDirty(vx, vy, GEO_EDIT_RADIUS, this.geoVersion);
        const cx0 = Math.max(0, Math.floor((vx - CHUNK_VERTEX_REACH) / CHUNK_TILES));
        const cx1 = Math.min(chunksPerSide - 1, Math.floor((vx + CHUNK_VERTEX_REACH) / CHUNK_TILES));
        const cy0 = Math.max(0, Math.floor((vy - CHUNK_VERTEX_REACH) / CHUNK_TILES));
        const cy1 = Math.min(chunksPerSide - 1, Math.floor((vy + CHUNK_VERTEX_REACH) / CHUNK_TILES));
        for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) this.gradeDirtyChunks.add(cy * chunksPerSide + cx);
      }
    }
  }

  /**
   * Returns and clears the render chunks (cy * CHUNKS_PER_SIDE + cx) whose terrain vertices the rail grading moved
   * since the last call. The renderer force-rebuilds them: a rail edit can regrade ground well outside the edited
   * tiles' chunk, which the chunk tile signatures cannot see.
   */
  public takeGradeDirtyChunks(): number[] {
    if (this.gradeDirtyChunks.size === 0) return [];
    const out = [...this.gradeDirtyChunks];
    this.gradeDirtyChunks.clear();
    return out;
  }

  public getViewWaterDepthCorners(
    tx: number,
    ty: number,
    rot: CameraRotation
  ): { dN: number; dE: number; dS: number; dW: number } {
    const N = this.size;
    if (tx < 0 || ty < 0 || tx >= N || ty >= N) return { dN: 2, dE: 2, dS: 2, dW: 2 };
    const S = this.stride;
    const d00 = this.vertexDepth[ty * S + tx];
    const d10 = this.vertexDepth[ty * S + (tx + 1)];
    const d11 = this.vertexDepth[(ty + 1) * S + (tx + 1)];
    const d01 = this.vertexDepth[(ty + 1) * S + tx];
    if (rot === 1) return { dN: d01, dE: d00, dS: d10, dW: d11 };
    if (rot === 2) return { dN: d11, dE: d01, dS: d00, dW: d10 };
    if (rot === 3) return { dN: d10, dE: d11, dS: d01, dW: d00 };
    return { dN: d00, dE: d10, dS: d11, dW: d01 };
  }

  public getViewTileCorners(
    tiles: Tile[][],
    tx: number,
    ty: number,
    rot: CameraRotation
  ): ViewTileCorners {
    const N = this.size;
    if (tx < 0 || ty < 0 || tx >= N || ty >= N) {
      return { hN: 0, hE: 0, hS: 0, hW: 0, planar: true, maxDelta: 0 };
    }
    const t = tiles[ty]?.[tx];
    if (!t) return { hN: 0, hE: 0, hS: 0, hW: 0, planar: true, maxDelta: 0 };

    // Solid buildings always occupy a planar leveled pad at tile/origin elevation
    if (this.isPad[ty * N + tx] === 1 || (t.elevation === 0 && (t.terrain === 'water' || t.terrain === 'deep_water'))) {
      const e = t.elevation;
      return { hN: e, hE: e, hS: e, hW: e, planar: true, maxDelta: 0 };
    }

    const S = this.stride;
    const h00 = this.vertexH[ty * S + tx];
    const h10 = this.vertexH[ty * S + (tx + 1)];
    const h11 = this.vertexH[(ty + 1) * S + (tx + 1)];
    const h01 = this.vertexH[(ty + 1) * S + tx];

    let hN = h00;
    let hE = h10;
    let hS = h11;
    let hW = h01;
    if (rot === 1) {
      hN = h01;
      hE = h00;
      hS = h10;
      hW = h11;
    } else if (rot === 2) {
      hN = h11;
      hE = h01;
      hS = h00;
      hW = h10;
    } else if (rot === 3) {
      hN = h10;
      hE = h11;
      hS = h01;
      hW = h00;
    }

    const maxH = Math.max(hN, hE, hS, hW);
    const minH = Math.min(hN, hE, hS, hW);
    const maxDelta = maxH - minH;
    return {
      hN,
      hE,
      hS,
      hW,
      planar: maxDelta < 0.04,
      maxDelta,
    };
  }
}
