import {
  CameraRotation,
  MAP_SIZE,
  Season,
  TILE_H,
  TILE_W,
  Tile,
} from '../types.ts';
import { rotateGridCoord, tileToWorld, unrotateTileIndex } from './isoMath.ts';
import { createScratchCanvas, getScratch2D, type ScratchCanvas } from './textureAtlas.ts';

export type ZoomLodTier = 0 | 1 | 2; // 0: <=0.50 (0.5x), 1: <=1.15 (1.0x), 2: >1.15 (1.75x)

export const CHUNK_TILES = 16;
export const CHUNK_GRID = MAP_SIZE / CHUNK_TILES; // 18 x 18 = 324 chunks
const MAX_CACHED_CHUNKS = 108;
const MAX_REBUILDS_PER_FRAME = 3;

export function getZoomLodTier(zoom: number): { tier: ZoomLodTier; scale: number } {
  if (zoom <= 0.52) return { tier: 0, scale: 0.55 };
  if (zoom <= 1.18) return { tier: 1, scale: 1.0 };
  return { tier: 2, scale: 1.75 };
}

export interface GroundChunkEntry {
  key: string;
  cx: number;
  cy: number;
  rot: CameraRotation;
  lod: ZoomLodTier;
  scale: number;
  canvas: ScratchCanvas;
  anchorWorldX: number;
  anchorWorldY: number;
  widthPx: number;
  heightPx: number;
  padX: number;
  padY: number;
  dirty: boolean;
  lastUsedFrame: number;
}

export type ChunkTileDrawer = (
  ctx: CanvasRenderingContext2D,
  rx: number,
  ry: number,
  t: Tile,
  sx: number,
  sy: number,
  z: number
) => void;

export class GroundChunkCache {
  private entries = new Map<string, GroundChunkEntry>();
  private dirtyMask = new Uint8Array(CHUNK_GRID * CHUNK_GRID);
  private lastRot: CameraRotation = 0;
  private lastSeason: Season = 'Spring';
  private lastDirtyVersion = -1;
  /** Where reading of WorldState.dirtyTileCoords stopped: its seq base and length at the last sync. */
  private lastDirtySeqBase = 0;
  private lastDirtyLen = 0;
  private lastOverlay = '';
  private frameCounter = 0;

  constructor() {
    this.dirtyMask.fill(1);
  }

  public markAllDirty(): void {
    this.dirtyMask.fill(1);
    for (const e of this.entries.values()) {
      e.dirty = true;
    }
  }

  public markWorldTileDirty(tx: number, ty: number, rot: CameraRotation): void {
    const { rx, ry } = rotateGridCoord(tx, ty, rot);
    const cx = Math.floor(rx / CHUNK_TILES);
    const cy = Math.floor(ry / CHUNK_TILES);
    const localX = rx - cx * CHUNK_TILES;
    const localY = ry - cy * CHUNK_TILES;

    const flagChunk = (gx: number, gy: number) => {
      if (gx < 0 || gy < 0 || gx >= CHUNK_GRID || gy >= CHUNK_GRID) return;
      this.dirtyMask[gy * CHUNK_GRID + gx] = 1;
      for (const e of this.entries.values()) {
        if (e.cx === gx && e.cy === gy && e.rot === rot) {
          e.dirty = true;
        }
      }
    };

    flagChunk(cx, cy);
    // 1-tile border halo so shared vertex slopes, roads, and cliffs stay seamless
    if (localX <= 1) flagChunk(cx - 1, cy);
    if (localX >= CHUNK_TILES - 2) flagChunk(cx + 1, cy);
    if (localY <= 1) flagChunk(cx, cy - 1);
    if (localY >= CHUNK_TILES - 2) flagChunk(cx, cy + 1);
  }

  public syncState(
    rot: CameraRotation,
    season: Season,
    overlay: string,
    dirtyVersion: number,
    dirtyCoords: readonly number[],
    /** WorldState.dirtyTileSeqBase: lets the list be trimmed between syncs (see WorldState.dirtyTileCoords). */
    dirtySeqBase = 0
  ): void {
    if (rot !== this.lastRot || season !== this.lastSeason || overlay !== this.lastOverlay) {
      this.lastRot = rot;
      this.lastSeason = season;
      this.lastOverlay = overlay;
      this.markAllDirty();
    } else if (dirtyVersion !== this.lastDirtyVersion) {
      const len = dirtyCoords.length;
      // First unread entry; -1 when entries were trimmed before this cache read them.
      const start =
        dirtySeqBase === this.lastDirtySeqBase
          ? len < this.lastDirtyLen
            ? -1
            : this.lastDirtyLen
          : this.lastDirtySeqBase + this.lastDirtyLen === dirtySeqBase
            ? 0
            : -1;
      if (start < 0 || len === start || len >= 512) {
        this.markAllDirty();
      } else {
        for (let i = start; i < len; i++) {
          const idx = dirtyCoords[i];
          const tx = idx % MAP_SIZE;
          const ty = Math.floor(idx / MAP_SIZE);
          this.markWorldTileDirty(tx, ty, rot);
        }
      }
    }
    this.lastDirtyVersion = dirtyVersion;
    this.lastDirtySeqBase = dirtySeqBase;
    this.lastDirtyLen = dirtyCoords.length;
  }

  public beginFrame(): number {
    return ++this.frameCounter;
  }

  private evictIfNeeded(): void {
    if (this.entries.size < MAX_CACHED_CHUNKS) return;
    let oldestKey: string | null = null;
    let oldestFrame = Infinity;
    for (const [k, v] of this.entries) {
      if (v.lastUsedFrame < oldestFrame) {
        oldestFrame = v.lastUsedFrame;
        oldestKey = k;
      }
    }
    if (oldestKey) {
      this.entries.delete(oldestKey);
    }
  }

  /**
   * Retrieves a ready chunk entry, building up to `rebuildsLeft` dirty chunks this frame.
   * Returns `{ entry, rebuilt }` or `null` if unavailable (caller falls back to immediate draw).
   */
  public acquireChunk(
    cx: number,
    cy: number,
    rot: CameraRotation,
    zoom: number,
    tiles: Tile[][],
    drawTile: ChunkTileDrawer,
    rebuildsRemaining: { count: number }
  ): GroundChunkEntry | null {
    if (cx < 0 || cy < 0 || cx >= CHUNK_GRID || cy >= CHUNK_GRID) return null;
    const { tier, scale } = getZoomLodTier(zoom);
    const key = `${cx},${cy}|r${rot}|z${tier}`;
    let entry = this.entries.get(key);
    const maskDirty = this.dirtyMask[cy * CHUNK_GRID + cx] === 1;

    if (entry && !entry.dirty && !maskDirty) {
      entry.lastUsedFrame = this.frameCounter;
      return entry;
    }

    if (rebuildsRemaining.count <= 0) {
      // Stale fallback for 1-2 frames during fast rotation / zoom transitions
      if (entry) {
        entry.lastUsedFrame = this.frameCounter;
        return entry;
      }
      return null;
    }

    const baseRx = cx * CHUNK_TILES;
    const baseRy = cy * CHUNK_TILES;
    const padX = Math.ceil(32 * scale);
    const padY = Math.ceil(46 * scale);
    const chunkW = Math.ceil(CHUNK_TILES * TILE_W * scale) + padX * 2;
    const chunkH = Math.ceil(CHUNK_TILES * TILE_H * scale) + padY * 2;

    if (!entry) {
      const canvas = createScratchCanvas(chunkW, chunkH);
      if (!canvas) return null;
      this.evictIfNeeded();
      const topWorld = tileToWorld(
        unrotateTileIndex(baseRx, baseRy, rot).tx,
        unrotateTileIndex(baseRx, baseRy, rot).ty,
        rot
      );
      entry = {
        key,
        cx,
        cy,
        rot,
        lod: tier,
        scale,
        canvas,
        anchorWorldX: topWorld.x,
        anchorWorldY: topWorld.y,
        widthPx: chunkW,
        heightPx: chunkH,
        padX,
        padY,
        dirty: true,
        lastUsedFrame: this.frameCounter,
      };
      this.entries.set(key, entry);
    }

    const g = getScratch2D(entry.canvas) as CanvasRenderingContext2D | null;
    if (!g) return null;

    rebuildsRemaining.count--;
    g.clearRect(0, 0, entry.widthPx, entry.heightPx);

    const anchorCenterX = entry.widthPx * 0.5;
    const anchorTopY = entry.padY;

    // Back-to-front painter's diagonal order inside this 16x16 view-space chunk
    for (let sum = 0; sum <= (CHUNK_TILES - 1) * 2; sum++) {
      const sLx = Math.max(0, sum - (CHUNK_TILES - 1));
      const eLx = Math.min(CHUNK_TILES - 1, sum);
      for (let lx = sLx; lx <= eLx; lx++) {
        const ly = sum - lx;
        const rx = baseRx + lx;
        const ry = baseRy + ly;
        const { tx, ty } = unrotateTileIndex(rx, ry, rot);
        const t = tiles[ty]?.[tx];
        if (!t) continue;
        const sx = anchorCenterX + (lx - ly) * (TILE_W * 0.5 * scale);
        const sy = anchorTopY + (lx + ly) * (TILE_H * 0.5 * scale) - t.elevation * 5 * scale;
        drawTile(g, rx, ry, t, sx, sy, scale);
      }
    }

    entry.dirty = false;
    entry.lastUsedFrame = this.frameCounter;
    this.dirtyMask[cy * CHUNK_GRID + cx] = 0;
    return entry;
  }

  public getDefaultRebuildBudget(): { count: number } {
    return { count: MAX_REBUILDS_PER_FRAME };
  }

  public clear(): void {
    this.entries.clear();
    this.dirtyMask.fill(1);
  }
}
