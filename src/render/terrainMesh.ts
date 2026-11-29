import {
  CameraRotation,
  ELEVATION_PX,
  MAP_SIZE,
  Season,
  StructureType,
  TILE_H,
  TILE_W,
  Tile,
} from '../types.ts';
import type { LightingRig } from './lighting.ts';
import type { TextureAtlas } from './textureAtlas.ts';
import { tileStyleEra } from './styleEra.ts';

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

const SHADE_HEX_CACHE = new Map<string, string>();

export function shadeColorMult(hex: string, mult: number): string {
  const q = Math.round(mult * 100);
  const key = `${hex}|${q}`;
  const cached = SHADE_HEX_CACHE.get(key);
  if (cached) return cached;

  let r = 128;
  let g = 148;
  let b = 96;
  if (hex.startsWith('#') && (hex.length === 7 || hex.length === 4)) {
    if (hex.length === 7) {
      r = parseInt(hex.slice(1, 3), 16);
      g = parseInt(hex.slice(3, 5), 16);
      b = parseInt(hex.slice(5, 7), 16);
    } else {
      r = parseInt(hex[1] + hex[1], 16);
      g = parseInt(hex[2] + hex[2], 16);
      b = parseInt(hex[3] + hex[3], 16);
    }
  } else if (hex.startsWith('rgb')) {
    const m = hex.match(/\d+/g);
    if (m && m.length >= 3) {
      r = Number(m[0]);
      g = Number(m[1]);
      b = Number(m[2]);
    }
  }
  const nr = Math.max(0, Math.min(255, Math.round(r * mult)));
  const ng = Math.max(0, Math.min(255, Math.round(g * mult)));
  const nb = Math.max(0, Math.min(255, Math.round(b * mult)));
  const out = `rgb(${nr},${ng},${nb})`;
  if (SHADE_HEX_CACHE.size > 2048) SHADE_HEX_CACHE.clear();
  SHADE_HEX_CACHE.set(key, out);
  return out;
}

/**
 * Computes Lambertian slope shading factor from view-space gradients (dhU, dhV)
 * against canonical WNW key light (-0.62, -0.36, 0.70), clamped to [0.78..1.16].
 */
export function computeFaceShade(dhU: number, dhV: number): number {
  const nx = -dhU * 0.55;
  const ny = -dhV * 0.55;
  const nz = 1.0;
  const len = Math.hypot(nx, ny, nz) || 1;
  const dot = (nx * -0.62 + ny * -0.36 + nz * 0.7) / len;
  // Neutral flat slope (0,0,1) dot = 0.70 -> map 0.70 to ~1.00
  const rel = dot / 0.7;
  return Math.max(0.78, Math.min(1.16, 0.72 + rel * 0.28));
}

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
  private waterDirty = true;
  public builtVersion = -1;
  /**
   * Bumps whenever the height field (vertexH / isPad) actually changes. `builtVersion` follows renderDirtyVersion,
   * which also bumps on every sim tick, so caches of derived heights key on this instead.
   */
  public geoVersion = 0;
  /**
   * Per 16x16 block: the `geoVersion` at which a height-field edit last reached the block (the edit's own block
   * plus every block within its influence radius). Caches of derived heights compare their stored stamp with the
   * block's, so an edit only invalidates its neighbourhood instead of the whole map. See `markGeoDirty`.
   */
  public readonly blockStamp = new Uint32Array(GEO_BLOCKS * GEO_BLOCKS);

  /** Stamp the blocks overlapping tiles [x-r, x+r] x [y-r, y+r] with the geoVersion this rebuild will produce. */
  private markGeoDirty(x: number, y: number, r: number): void {
    const stamp = this.geoVersion + 1;
    const bx0 = Math.max(0, (x - r) >> GEO_BLOCK_SHIFT);
    const bx1 = Math.min(GEO_BLOCKS - 1, (x + r) >> GEO_BLOCK_SHIFT);
    const by0 = Math.max(0, (y - r) >> GEO_BLOCK_SHIFT);
    const by1 = Math.min(GEO_BLOCKS - 1, (y + r) >> GEO_BLOCK_SHIFT);
    for (let by = by0; by <= by1; by++) for (let bx = bx0; bx <= bx1; bx++) this.blockStamp[by * GEO_BLOCKS + bx] = stamp;
  }

  public invalidate(): void {
    this.builtVersion = -1;
    this.waterDirty = true;
  }

  public rebuildIfNeeded(tiles: Tile[][], dirtyVersion: number): void {
    if (this.builtVersion === dirtyVersion && this.builtVersion >= 0) return;
    const isInitial = this.builtVersion < 0;
    this.builtVersion = dirtyVersion;

    const N = this.size;
    const S = this.stride;

    // 1. Identify flattened building pads and check if terrain/pad/water geometry actually changed
    let geoChanged = isInitial;
    let waterChanged = isInitial || this.waterDirty;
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
        // A pad's height is its origin tile's elevation, so a footprint tile changes without its own key changing.
        if (gKey !== this.tileGeoKey[idx] || newPadElev !== padElev[idx]) {
          this.tileGeoKey[idx] = gKey;
          geoChanged = true;
          if (!isInitial) this.markGeoDirty(x, y, GEO_EDIT_RADIUS);
        }
        if (wKey !== this.tileWaterKey[idx]) {
          this.tileWaterKey[idx] = wKey;
          waterChanged = true;
          if (!isInitial) this.markGeoDirty(x, y, GEO_WATER_RADIUS);
        }
        this.isPad[idx] = isPadFlag;
        padElev[idx] = newPadElev;
      }
    }

    if (!geoChanged) return;
    // A first build, or invalidate() (builtVersion -1), has no per-tile baseline: everything is new.
    if (isInitial) this.blockStamp.fill(this.geoVersion + 1);
    this.geoVersion++;

    // 2. Derive continuous vertex heightfield (129x129)
    for (let vy = 0; vy <= N; vy++) {
      for (let vx = 0; vx <= N; vx++) {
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

        let h = 0;
        if (padCnt > 0) {
          h = padSum / padCnt;
        } else if (hasWater) {
          h = 0;
        } else if (cnt > 0) {
          // Preserve crisp mountain ridges on steep steps while smoothing gentle rolling terrain
          if (maxE - minE >= 2.2) {
            h = maxE - 0.15;
          } else {
            h = sum / cnt;
          }
        }
        this.vertexH[vy * S + vx] = h;
      }
    }

    if (!waterChanged) return;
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

function lerpRgb(c0: [number, number, number], c1: [number, number, number], t: number): [number, number, number] {
  const f = Math.max(0, Math.min(1, t));
  return [
    Math.round(c0[0] + (c1[0] - c0[0]) * f),
    Math.round(c0[1] + (c1[1] - c0[1]) * f),
    Math.round(c0[2] + (c1[2] - c0[2]) * f),
  ];
}

function waterRgbForDepth(d: number, wave: number, nightFactor: number): string {
  // Smooth coastal turquoise (#5ce1dc) -> aqua (#28b2cc) -> cerulean (#1a72ae) -> marine cobalt (#10457a)
  let rgb: [number, number, number];
  if (d <= 0.85) {
    rgb = lerpRgb([92, 225, 220], [40, 178, 204], d / 0.85);
  } else if (d <= 2.1) {
    rgb = lerpRgb([40, 178, 204], [26, 114, 174], (d - 0.85) / 1.25);
  } else {
    rgb = lerpRgb([26, 114, 174], [16, 69, 122], (d - 2.1) / 1.8);
  }
  const wShift = Math.round(wave * (d < 1.5 ? 0.9 : 0.45));
  const darkMult = nightFactor > 0.25 ? 1 - nightFactor * 0.44 : 1;
  const r = Math.max(0, Math.min(255, Math.round((rgb[0] + wShift) * darkMult)));
  const g = Math.max(0, Math.min(255, Math.round((rgb[1] + wShift) * darkMult)));
  const b = Math.max(0, Math.min(255, Math.round((rgb[2] + wShift * 0.6) * darkMult)));
  return `rgb(${r},${g},${b})`;
}

/** A mild (snowless) winter's ground: cold, muted, frosted grass and stone, nothing white. */
function getMildWinterTopColor(t: Tile): string {
  const v = t.variant % 3;
  if (t.terrain === 'sand') return v === 0 ? '#cfc7b0' : '#c4bca6';
  if (t.terrain === 'mountain') return t.elevation >= 4 ? '#b9bcbc' : v === 0 ? '#7d8580' : '#737b77';
  if (t.terrain === 'hill') return v === 0 ? '#7f9168' : '#889a70';
  if (t.terrain === 'fertile') return v === 0 ? '#76906a' : '#7e9873';
  if (t.terrain === 'forest') return v === 0 ? '#50705c' : '#587865';
  return v === 0 ? '#7f9873' : '#88a07c';
}

function getBaseTopColor(t: Tile, season: Season, timeSec: number, snowy = true): string {
  const v = t.variant % 3;
  if (t.terrain === 'lava') {
    const glow = Math.sin(timeSec * 5 + t.x + t.y) * 20;
    return `rgb(${235 + Math.round(glow * 0.5)}, ${85 + Math.round(glow)}, 24)`;
  }
  if (t.terrain === 'scorched') return '#4a433d';
  if (season === 'Winter' && !snowy) return getMildWinterTopColor(t);
  if (t.terrain === 'sand') {
    if (season === 'Winter') return v === 0 ? '#dfd8c6' : '#d4ccb8';
    return v === 0 ? '#eedab0' : '#e5ce9c';
  }
  if (t.terrain === 'mountain') {
    if (season === 'Winter') return t.elevation >= 3 ? '#f1f5f9' : '#cbd5e1';
    return t.elevation >= 4 ? '#d8d4c8' : v === 0 ? '#8c9484' : '#7f8978';
  }
  if (t.terrain === 'hill') {
    if (season === 'Winter') return v === 0 ? '#d8e6ef' : '#e4eef5';
    if (season === 'Autumn') return v === 0 ? '#799c46' : '#83a84e';
    return v === 0 ? '#88b24e' : '#92bd56';
  }
  if (t.terrain === 'fertile') {
    if (season === 'Winter') return v === 0 ? '#dbe7ec' : '#e5eff3';
    if (season === 'Autumn') return v === 0 ? '#6e9642' : '#78a24a';
    if (season === 'Spring') return v === 0 ? '#68aa4a' : '#72b652';
    return v === 0 ? '#6aa84a' : '#74b452';
  }
  if (t.terrain === 'forest') {
    if (season === 'Winter') return '#cad8e0';
    if (season === 'Autumn') return '#5e883e';
    return v === 0 ? '#578d40' : '#609848';
  }
  if (season === 'Winter') return v === 0 ? '#e3ecf3' : '#ecf3f8';
  if (season === 'Autumn') return v === 0 ? '#739844' : '#7da34b';
  if (season === 'Spring') return v === 0 ? '#7cb64a' : '#86c052';
  return v === 0 ? '#7fb24a' : '#88bc52';
}

export function drawSlopedTerrainTile(
  ctx: CanvasRenderingContext2D,
  mesh: TerrainMeshCache,
  tiles: Tile[][],
  t: Tile,
  sx: number,
  sy: number,
  z: number,
  rot: CameraRotation,
  season: Season,
  timeSec: number,
  lighting?: LightingRig,
  atlas?: TextureAtlas,
  gridStroke?: string,
  gridLineWidth = 0.65,
  /** Snowy vs mild winter (WorldState.getSnowyWinter). A mild winter has no white ground or snow grain. */
  snowy = true
): ViewTileCorners {
  const tileW = TILE_W * z;
  const tileH = TILE_H * z;
  const hw = tileW * 0.5;
  const hh = tileH * 0.5;
  const N = MAP_SIZE;

  const corners = mesh.getViewTileCorners(tiles, t.x, t.y, rot);
  const baseElev = t.elevation;
  const dyN = (baseElev - corners.hN) * ELEVATION_PX * z;
  const dyE = (baseElev - corners.hE) * ELEVATION_PX * z;
  const dyS = (baseElev - corners.hS) * ELEVATION_PX * z;
  const dyW = (baseElev - corners.hW) * ELEVATION_PX * z;

  const pN: [number, number] = [sx, sy + dyN];
  const pE: [number, number] = [sx + hw + 0.35, sy + hh + dyE];
  const pS: [number, number] = [sx, sy + tileH + dyS + 0.35];
  const pW: [number, number] = [sx - hw - 0.35, sy + hh + dyW];

  // Smooth vertex-blended bathymetric water rendering (Plate 1)
  if (t.elevation === 0 && (t.terrain === 'water' || t.terrain === 'deep_water')) {
    const dist = mesh.shoreDist[t.y * N + t.x] ?? (t.terrain === 'deep_water' ? 3 : 1);
    const wave = Math.sin(timeSec * 2.1 + (t.x + t.y) * 0.55) * 4;
    const nf = lighting?.nightFactor ?? 0;
    const vd = mesh.getViewWaterDepthCorners(t.x, t.y, rot);
    const dVals: Array<[number, [number, number]]> = [
      [vd.dN, pN],
      [vd.dE, pE],
      [vd.dS, pS],
      [vd.dW, pW],
    ];
    let minD = dVals[0];
    let maxD = dVals[0];
    for (const pair of dVals) {
      if (pair[0] < minD[0]) minD = pair;
      if (pair[0] > maxD[0]) maxD = pair;
    }

    ctx.beginPath();
    ctx.moveTo(pN[0], pN[1]);
    ctx.lineTo(pE[0], pE[1]);
    ctx.lineTo(pS[0], pS[1]);
    ctx.lineTo(pW[0], pW[1]);
    ctx.closePath();
    if (maxD[0] - minD[0] > 0.12 && Math.hypot(maxD[1][0] - minD[1][0], maxD[1][1] - minD[1][1]) > 2) {
      const grad = ctx.createLinearGradient(minD[1][0], minD[1][1], maxD[1][0], maxD[1][1]);
      grad.addColorStop(0, waterRgbForDepth(minD[0], wave, nf));
      grad.addColorStop(1, waterRgbForDepth(maxD[0], wave, nf));
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = waterRgbForDepth(dist, wave, nf);
    }
    ctx.fill();

    // Animated shallow caustic lattice shimmer (zoom-gated)
    if (dist <= 2 && z >= 0.45 && atlas?.causticPattern && t.structure === 'none') {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = dist === 1 ? 0.16 : 0.08;
      ctx.fillStyle = atlas.causticPattern;
      ctx.translate((timeSec * 9) % 128, (timeSec * 5) % 128);
      ctx.beginPath();
      ctx.moveTo(pN[0] - ((timeSec * 9) % 128), pN[1] - ((timeSec * 5) % 128));
      ctx.lineTo(pE[0] - ((timeSec * 9) % 128), pE[1] - ((timeSec * 5) % 128));
      ctx.lineTo(pS[0] - ((timeSec * 9) % 128), pS[1] - ((timeSec * 5) % 128));
      ctx.lineTo(pW[0] - ((timeSec * 9) % 128), pW[1] - ((timeSec * 5) % 128));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Gentle straight horizontal water ripple glints (no circular smile arcs!)
    if (dist <= 2 && z >= 0.65 && t.structure === 'none' && (t.x * 7 + t.y * 13) % 3 === 0) {
      const rippleAlpha = dist === 1 ? 0.24 : 0.14;
      ctx.strokeStyle = `rgba(224, 252, 255, ${rippleAlpha})`;
      ctx.lineWidth = Math.max(0.65, 0.85 * z);
      ctx.beginPath();
      ctx.moveTo(sx - 4.5 * z, sy + hh - 0.8 * z);
      ctx.lineTo(sx + 1.5 * z, sy + hh - 0.8 * z);
      ctx.stroke();
    }

    // Plate 4 dusk/night golden harbor water reflection ripples
    if (lighting && lighting.nightFactor > 0.22 && dist <= 2 && z >= 0.45 && t.structure === 'none') {
      const shimmer = 0.14 + 0.12 * Math.sin(timeSec * 3.1 + t.x * 1.1 + t.y * 0.9);
      ctx.strokeStyle = `rgba(253, 210, 118, ${(shimmer * lighting.nightFactor).toFixed(2)})`;
      ctx.lineWidth = Math.max(0.7, 1.0 * z);
      ctx.beginPath();
      ctx.moveTo(sx - 5.5 * z, sy + hh - 1.2 * z);
      ctx.lineTo(sx - 1.0 * z, sy + hh - 1.2 * z);
      ctx.moveTo(sx + 1.5 * z, sy + hh + 2.2 * z);
      ctx.lineTo(sx + 6.5 * z, sy + hh + 2.2 * z);
      ctx.stroke();
    }

    if (gridStroke) {
      ctx.strokeStyle = gridStroke;
      ctx.lineWidth = gridLineWidth;
      ctx.beginPath();
      ctx.moveTo(pN[0], pN[1]);
      ctx.lineTo(pE[0], pE[1]);
      ctx.lineTo(pS[0], pS[1]);
      ctx.lineTo(pW[0], pW[1]);
      ctx.closePath();
      ctx.stroke();
    }

    // Waterfall cascade when higher neighboring river/canal spills into this tile
    if (t.hasWaterfall && z >= 0.4) {
      const foamOffset = (timeSec * 14) % (6 * z);
      ctx.fillStyle = 'rgba(224, 247, 255, 0.72)';
      for (let i = 0; i < 4; i++) {
        const fx = sx - 5 * z + i * 3.2 * z;
        const fy = sy + hh - 6 * z + ((foamOffset + i * 2.1 * z) % (8 * z));
        ctx.fillRect(fx, fy, 1.8 * z, 4.5 * z);
      }
    }
    return corners;
  }

  const baseHex = getBaseTopColor(t, season, timeSec, snowy);
  const ambientTint = lighting ? lighting.landTintMult : 1;

  if (corners.planar) {
    const shade = computeFaceShade(0, 0) * ambientTint;
    const fillCol = shadeColorMult(baseHex, shade);
    ctx.beginPath();
    ctx.moveTo(pN[0], pN[1]);
    ctx.lineTo(pE[0], pE[1]);
    ctx.lineTo(pS[0], pS[1]);
    ctx.lineTo(pW[0], pW[1]);
    ctx.closePath();
    ctx.fillStyle = fillCol;
    ctx.fill();
    ctx.strokeStyle = gridStroke ?? fillCol;
    ctx.lineWidth = gridStroke ? gridLineWidth : 0.45;
    ctx.stroke();
  } else {
    // Split along shorter elevation diagonal to prevent saddle creases
    const diagNS = Math.abs(corners.hN - corners.hS);
    const diagEW = Math.abs(corners.hE - corners.hW);

    const fillTri = (a: [number, number], b: [number, number], c: [number, number], col: string) => {
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.lineTo(c[0], c[1]);
      ctx.closePath();
      ctx.fillStyle = col;
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 0.45; // Seam guard prevents hairline gaps between triangles
      ctx.stroke();
    };

    const amplify = (sh: number) =>
      (sh > 1 ? Math.min(1.26, sh * 1.09) : Math.max(0.66, sh * 0.88)) * ambientTint;

    if (diagNS <= diagEW) {
      // Split N-S: tri1=(N, E, S), tri2=(N, S, W)
      const sh1 = amplify(computeFaceShade(corners.hE - (corners.hN + corners.hS) * 0.5, corners.hS - corners.hN));
      const sh2 = amplify(computeFaceShade((corners.hN + corners.hS) * 0.5 - corners.hW, corners.hS - corners.hN));
      fillTri(pN, pE, pS, shadeColorMult(baseHex, sh1));
      fillTri(pN, pS, pW, shadeColorMult(baseHex, sh2));
    } else {
      // Split E-W: tri1=(N, E, W), tri2=(E, S, W)
      const sh1 = amplify(computeFaceShade(corners.hE - corners.hW, (corners.hE + corners.hW) * 0.5 - corners.hN));
      const sh2 = amplify(computeFaceShade(corners.hE - corners.hW, corners.hS - (corners.hE + corners.hW) * 0.5));
      fillTri(pN, pE, pW, shadeColorMult(baseHex, sh1));
      fillTri(pE, pS, pW, shadeColorMult(baseHex, sh2));
    }

    if (gridStroke) {
      ctx.strokeStyle = gridStroke;
      ctx.lineWidth = gridLineWidth;
      ctx.beginPath();
      ctx.moveTo(pN[0], pN[1]);
      ctx.lineTo(pE[0], pE[1]);
      ctx.lineTo(pS[0], pS[1]);
      ctx.lineTo(pW[0], pW[1]);
      ctx.closePath();
      ctx.stroke();
    }
  }

  // Subtle surface micro-grain overlay from pre-baked atlas at close zoom
  if (z >= 0.65 && atlas && t.structure === 'none' && t.terrain !== 'lava') {
    const patKey =
      t.terrain === 'sand'
        ? 'sand'
        : t.terrain === 'mountain'
          ? 'cliff'
          : season === 'Winter' && snowy
            ? 'snow'
            : 'grass';
    const pat = atlas.patterns[patKey];
    if (pat) {
      ctx.save();
      ctx.fillStyle = pat;
      ctx.beginPath();
      ctx.moveTo(pN[0], pN[1]);
      ctx.lineTo(pE[0], pE[1]);
      ctx.lineTo(pS[0], pS[1]);
      ctx.lineTo(pW[0], pW[1]);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  // Waterfall cascade on sloping riverbeds
  if (t.hasWaterfall && z >= 0.4) {
    const dropPx = Math.max(4, (corners.maxDelta + 1) * ELEVATION_PX) * z;
    const waveOff = (timeSec * 16) % dropPx;
    ctx.fillStyle = 'rgba(224, 247, 255, 0.78)';
    for (let i = 0; i < 4; i++) {
      const fx = sx - 4.5 * z + i * 3.0 * z;
      const fy = pS[1] - dropPx * 0.6 + ((waveOff + i * 2.5 * z) % dropPx);
      ctx.fillRect(fx, fy, 1.8 * z, 3.8 * z);
    }
  }

  return corners;
}

/**
 * Draws stratified 3-band geological cliffs or dressed retaining walls along exposed SW/SE edges.
 */
export function drawStratifiedCliffEdge(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  drop0Px: number,
  drop1Px: number,
  isSE: boolean,
  t: Tile,
  isPadWall: boolean,
  z: number
): void {
  if (drop0Px <= 0.4 && drop1Px <= 0.4) return;
  const maxDrop = Math.max(drop0Px, drop1Px);
  const quad = (tFrac0: number, tFrac1: number, col: string) => {
    ctx.beginPath();
    ctx.moveTo(x0, y0 + drop0Px * tFrac0);
    ctx.lineTo(x1, y1 + drop1Px * tFrac0);
    ctx.lineTo(x1, y1 + drop1Px * tFrac1);
    ctx.lineTo(x0, y0 + drop0Px * tFrac1);
    ctx.closePath();
    ctx.fillStyle = col;
    ctx.fill();
  };

  if (isPadWall) {
    // Dressed stone seawall / riprap waterfront embankment with coping cap and staggered boulders
    const modern = tileStyleEra(t.structureEra, t.x, t.y) >= 3;
    const capC = modern ? (isSE ? '#cbd5e1' : '#ede7db') : isSE ? '#b8b0a2' : '#ded6c8';
    const topC = modern ? (isSE ? '#8d8b86' : '#afa99f') : isSE ? '#8f877b' : '#b2aa9c';
    const botC = modern ? (isSE ? '#615e59' : '#7b766e') : isSE ? '#665e53' : '#857d71';
    quad(0, 0.22, capC);
    quad(0.22, 0.65, topC);
    quad(0.65, 1.0, botC);
    if (z >= 0.65) {
      ctx.strokeStyle = 'rgba(20, 24, 30, 0.30)';
      ctx.lineWidth = Math.max(0.55, 0.7 * z);
      for (const f of [0.22, 0.48, 0.76]) {
        const jx = x0 + (x1 - x0) * f;
        const dropF = drop0Px + (drop1Px - drop0Px) * f;
        const jyTop = y0 + (y1 - y0) * f + dropF * 0.22;
        const jyBot = y0 + (y1 - y0) * f + dropF * 0.96;
        ctx.beginPath();
        ctx.moveTo(jx, jyTop);
        ctx.lineTo(jx, jyBot);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(x0, y0 + drop0Px * 0.62);
      ctx.lineTo(x1, y1 + drop1Px * 0.62);
      ctx.stroke();
    }
  } else if (maxDrop >= 6.5 * z) {
    // Craggy multi-faceted warm cream/ochre limestone cliff + overhanging green turf lip & vertical crevices
    quad(0, 0.14, isSE ? '#4f782d' : '#6c9c3e'); // overhanging green turf lip
    quad(0.14, 0.44, isSE ? '#ad9978' : '#e0d2b6'); // sunlit cream limestone
    quad(0.44, 0.76, isSE ? '#8f7b5c' : '#cab896'); // mid ochre sandstone
    quad(0.76, 1.0, isSE ? '#6a5a44' : '#9c8a6c'); // deep talus base
    if (z >= 0.55) {
      ctx.strokeStyle = 'rgba(42, 32, 22, 0.34)';
      ctx.lineWidth = Math.max(0.6, 0.75 * z);
      for (const band of [0.44, 0.76]) {
        ctx.beginPath();
        ctx.moveTo(x0, y0 + drop0Px * band);
        ctx.lineTo(x1, y1 + drop1Px * band);
        ctx.stroke();
      }
      // Diagonal rock fracture crevices for jagged SC3K limestone readability
      ctx.strokeStyle = isSE ? 'rgba(34, 26, 18, 0.42)' : 'rgba(66, 50, 34, 0.36)';
      for (const f of [0.22, 0.52, 0.80]) {
        const cx = x0 + (x1 - x0) * f;
        const dropF = drop0Px + (drop1Px - drop0Px) * f;
        const cyTop = y0 + (y1 - y0) * f + dropF * 0.14;
        const cyBot = y0 + (y1 - y0) * f + dropF * 0.94;
        ctx.beginPath();
        ctx.moveTo(cx, cyTop);
        ctx.lineTo(cx + (isSE ? 1.8 : -1.8) * z, (cyTop + cyBot) * 0.5);
        ctx.lineTo(cx, cyBot);
        ctx.stroke();
      }
    }
  } else {
    quad(0, 0.28, isSE ? '#73583b' : '#967450');
    quad(0.28, 1.0, isSE ? '#584838' : '#755f4a');
  }

  ctx.strokeStyle = 'rgba(12, 18, 28, 0.36)';
  ctx.lineWidth = 0.65;
  ctx.beginPath();
  ctx.moveTo(x0, y0 + drop0Px);
  ctx.lineTo(x1, y1 + drop1Px);
  ctx.stroke();
}
