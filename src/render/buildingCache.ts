import {
  CameraRotation,
  DistrictArchTheme,
  Season,
  StructureType,
  TILE_H,
  TILE_W,
} from '../types.ts';
import { getZoomLodTier, type ZoomLodTier } from './chunkCache.ts';
import { createScratchCanvas, getScratch2D, type ScratchCanvas } from './textureAtlas.ts';
import type { StyleEra } from './styleEra.ts';

const MAX_BUILDING_STAMPS = 600;

export interface BuildingStampEntry {
  key: string;
  canvas: ScratchCanvas;
  emissiveCanvas?: ScratchCanvas | null;
  anchorX: number;
  anchorY: number;
  widthPx: number;
  heightPx: number;
  scale: number;
  lastUsedFrame: number;
}

export interface BuildingCacheKeyParams {
  st: StructureType;
  era: StyleEra;
  level: 1 | 2 | 3;
  mw: number;
  mh: number;
  archStyle: number;
  palIdx: number;
  archTheme: DistrictArchTheme;
  season: Season;
  nightBucket: 0 | 1;
  rot: CameraRotation;
  zoom: number;
  facingMask: number;
  civColor: string;
  historic: boolean;
  blockaded: boolean;
}

export function buildBuildingStampKey(p: BuildingCacheKeyParams): { key: string; lod: ZoomLodTier; scale: number } {
  const { tier, scale } = getZoomLodTier(p.zoom);
  const key = `${p.st}|e${p.era}|l${p.level}|${p.mw}x${p.mh}|a${p.archStyle}|p${p.palIdx}|t${p.archTheme}|s${p.season}|n${p.nightBucket}|r${p.rot}|z${tier}|f${p.facingMask}|c${p.civColor}|h${p.historic ? 1 : 0}|b${p.blockaded ? 1 : 0}`;
  return { key, lod: tier, scale };
}

export class BuildingStampCache {
  private cache = new Map<string, BuildingStampEntry>();
  private lastSeason: Season = 'Spring';
  private frameCounter = 0;

  public beginFrame(season: Season): number {
    if (season !== this.lastSeason) {
      this.lastSeason = season;
      this.clear();
    }
    return ++this.frameCounter;
  }

  public get(key: string): BuildingStampEntry | undefined {
    const entry = this.cache.get(key);
    if (!entry) return undefined;
    entry.lastUsedFrame = this.frameCounter;
    return entry;
  }

  public getOrCreate(
    params: BuildingCacheKeyParams,
    renderFn: (
      ctx: CanvasRenderingContext2D,
      sx: number,
      sy: number,
      z: number
    ) => void,
    renderEmissiveFn?: (
      ctx: CanvasRenderingContext2D,
      sx: number,
      sy: number,
      z: number
    ) => void
  ): BuildingStampEntry | null {
    const { key, scale } = buildBuildingStampKey(params);
    const existing = this.get(key);
    if (existing) return existing;

    const spanTiles = Math.max(params.mw, params.mh);
    const widthPx = Math.ceil((spanTiles * TILE_W + 44) * scale);
    const topHeadroom = Math.ceil((54 + spanTiles * 18) * scale);
    const botPad = Math.ceil((spanTiles * TILE_H + 16) * scale);
    const heightPx = topHeadroom + botPad;

    const canvas = createScratchCanvas(widthPx, heightPx);
    const g = getScratch2D(canvas) as CanvasRenderingContext2D | null;
    if (!canvas || !g) return null;

    // Anchor (sx, sy) places the tile's top-center diamond vertex cleanly inside padded canvas
    const anchorX = widthPx * 0.5 + ((params.mh - params.mw) * TILE_W * 0.25 * scale);
    const anchorY = topHeadroom;

    renderFn(g, anchorX, anchorY, scale);

    let emissiveCanvas: ScratchCanvas | null = null;
    if (renderEmissiveFn && params.nightBucket === 1) {
      const ec = createScratchCanvas(widthPx, heightPx);
      const eg = getScratch2D(ec) as CanvasRenderingContext2D | null;
      if (ec && eg) {
        renderEmissiveFn(eg, anchorX, anchorY, scale);
        emissiveCanvas = ec;
      }
    }

    this.evictIfNeeded();
    const entry: BuildingStampEntry = {
      key,
      canvas,
      emissiveCanvas,
      anchorX,
      anchorY,
      widthPx,
      heightPx,
      scale,
      lastUsedFrame: this.frameCounter,
    };
    this.cache.set(key, entry);
    return entry;
  }

  private evictIfNeeded(): void {
    if (this.cache.size < MAX_BUILDING_STAMPS) return;
    let oldestKey: string | null = null;
    let oldestFrame = Infinity;
    for (const [k, v] of this.cache) {
      if (v.lastUsedFrame < oldestFrame) {
        oldestFrame = v.lastUsedFrame;
        oldestKey = k;
      }
    }
    if (oldestKey) {
      this.cache.delete(oldestKey);
    }
  }

  public clear(): void {
    this.cache.clear();
  }

  public get size(): number {
    return this.cache.size;
  }
}
