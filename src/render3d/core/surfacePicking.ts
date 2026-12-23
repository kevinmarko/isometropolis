import * as THREE from 'three';
import { GEO_BLOCKS, GEO_BLOCK_SHIFT, type TerrainMeshCache, type ViewTileCorners } from '../../render/terrainMesh.ts';
import type { WorldState } from '../../sim/engine.ts';
import { CameraRotation, MAP_SIZE, Tile } from '../../types.ts';
import { ELEV_UNIT, WATER_Y, computeSeaLevelLift, isWaterTile } from '../coords3d.ts';
import { getRoadDeckHeightAt } from '../roads/splines.ts';
import { isNaturalTile, liveTileKey, naturalTileSurface, terrainSurfaceHeightAt } from '../terrainField.ts';

export const MAX_MIRACLE_TILES = 2048;
export const MAX_MIRACLE_RINGS = 32;

const _UP = new THREE.Vector3(0, 1, 0);

export class SurfaceCornerCache {
  private mesh: TerrainMeshCache | null = null;
  private tiles: Tile[][] | null = null;
  private built = Number.NaN;
  private geo = Number.NaN;
  private epoch = 0;
  private corners: Float64Array | null = null;
  private natural: Uint8Array | null = null;
  private keys: Int32Array | null = null;
  private stamps: Uint32Array | null = null;
  private checked: Uint32Array | null = null;
  public hits = 0;
  public misses = 0;

  public lookup(mesh: TerrainMeshCache, tiles: Tile[][], tx: number, ty: number): number {
    if (!this.corners) {
      this.corners = new Float64Array(MAP_SIZE * MAP_SIZE * 4);
      this.natural = new Uint8Array(MAP_SIZE * MAP_SIZE);
      this.keys = new Int32Array(MAP_SIZE * MAP_SIZE);
      this.stamps = new Uint32Array(MAP_SIZE * MAP_SIZE);
      this.checked = new Uint32Array(MAP_SIZE * MAP_SIZE);
    }
    const keys = this.keys!;
    const checked = this.checked!;
    if (mesh !== this.mesh || tiles !== this.tiles) {
      this.mesh = mesh;
      this.tiles = tiles;
      keys.fill(-1);
      this.built = Number.NaN;
    }
    if (mesh.builtVersion !== this.built || mesh.geoVersion !== this.geo) {
      this.built = mesh.builtVersion;
      this.geo = mesh.geoVersion;
      this.epoch++;
    }
    const idx = ty * MAP_SIZE + tx;
    if (checked[idx] === this.epoch) {
      this.hits++;
      return this.natural![idx] ? idx * 4 : -1;
    }
    checked[idx] = this.epoch;
    const stamp = mesh.blockStamp[(ty >> GEO_BLOCK_SHIFT) * GEO_BLOCKS + (tx >> GEO_BLOCK_SHIFT)];
    const key = liveTileKey(mesh, tiles, tx, ty);
    if (keys[idx] === key && this.stamps![idx] === stamp) {
      this.hits++;
      return this.natural![idx] ? idx * 4 : -1;
    }
    this.misses++;
    keys[idx] = key;
    this.stamps![idx] = stamp;
    const nat = isNaturalTile(mesh, tiles[ty][tx]);
    this.natural![idx] = nat ? 1 : 0;
    if (!nat) return -1;
    const s = naturalTileSurface(mesh, tiles, tx, ty);
    const n = s.sub;
    const c = this.corners;
    const o = idx * 4;
    c[o] = s.sample(0, 0) / ELEV_UNIT;
    c[o + 1] = s.sample(n, 0) / ELEV_UNIT;
    c[o + 2] = s.sample(n, n) / ELEV_UNIT;
    c[o + 3] = s.sample(0, n) / ELEV_UNIT;
    return o;
  }

  public get cornerArray(): Float64Array {
    return this.corners ?? new Float64Array(0);
  }
}

export const surfaceCornerCache = new SurfaceCornerCache();

export function surfaceViewTileCorners(
  mesh: TerrainMeshCache,
  tiles: Tile[][],
  tx: number,
  ty: number,
  rot: CameraRotation,
  cache: SurfaceCornerCache | null = surfaceCornerCache
): ViewTileCorners & { deck?: { hN: number; hE: number; hS: number; hW: number } } {
  const ground = groundViewTileCorners(mesh, tiles, tx, ty, rot, cache);
  const t = tiles[ty]?.[tx];
  if (!t || !carriesRaisedDeck(t)) return ground;
  const e = 1e-3;
  const d00 = getRoadDeckHeightAt(mesh, tiles, tx + e, ty + e) / ELEV_UNIT;
  const d10 = getRoadDeckHeightAt(mesh, tiles, tx + 1 - e, ty + e) / ELEV_UNIT;
  const d11 = getRoadDeckHeightAt(mesh, tiles, tx + 1 - e, ty + 1 - e) / ELEV_UNIT;
  const d01 = getRoadDeckHeightAt(mesh, tiles, tx + e, ty + 1 - e) / ELEV_UNIT;
  let deck = { hN: d00, hE: d10, hS: d11, hW: d01 };
  if (rot === 1) deck = { hN: d01, hE: d00, hS: d10, hW: d11 };
  else if (rot === 2) deck = { hN: d11, hE: d01, hS: d00, hW: d10 };
  else if (rot === 3) deck = { hN: d10, hE: d11, hS: d01, hW: d00 };
  return { ...ground, deck };
}

function carriesRaisedDeck(t: Tile): boolean {
  if (t.tunnelTube || t.isTunnel) return false;
  return (
    t.structure === 'bridge' ||
    t.structure === 'drawbridge' ||
    t.structure === 'rail_bridge' ||
    t.structure === 'highway_ramp' ||
    t.structure === 'highway_interchange' ||
    t.elevatedDeck !== undefined
  );
}

function groundViewTileCorners(
  mesh: TerrainMeshCache,
  tiles: Tile[][],
  tx: number,
  ty: number,
  rot: CameraRotation,
  cache: SurfaceCornerCache | null
): ViewTileCorners {
  const t = tiles[ty]?.[tx];
  let h00: number, h10: number, h11: number, h01: number;
  if (cache && t && tx >= 0 && ty >= 0 && tx < MAP_SIZE && ty < MAP_SIZE) {
    const o = cache.lookup(mesh, tiles, tx, ty);
    if (o < 0) return mesh.getViewTileCorners(tiles, tx, ty, rot);
    const c = cache.cornerArray;
    h00 = c[o];
    h10 = c[o + 1];
    h11 = c[o + 2];
    h01 = c[o + 3];
  } else {
    if (!t || !isNaturalTile(mesh, t)) return mesh.getViewTileCorners(tiles, tx, ty, rot);
    const s = naturalTileSurface(mesh, tiles, tx, ty);
    const n = s.sub;
    h00 = s.sample(0, 0) / ELEV_UNIT;
    h10 = s.sample(n, 0) / ELEV_UNIT;
    h11 = s.sample(n, n) / ELEV_UNIT;
    h01 = s.sample(0, n) / ELEV_UNIT;
  }
  let hN = h00;
  let hE = h10;
  let hS = h11;
  let hW = h01;
  if (rot === 1) {
    hN = h01; hE = h00; hS = h10; hW = h11;
  } else if (rot === 2) {
    hN = h11; hE = h01; hS = h00; hW = h10;
  } else if (rot === 3) {
    hN = h10; hE = h11; hS = h01; hW = h00;
  }
  const maxH = Math.max(hN, hE, hS, hW);
  const minH = Math.min(hN, hE, hS, hW);
  return { hN, hE, hS, hW, planar: maxH - minH < 1e-6, maxDelta: maxH - minH };
}

export function computeShadowHalfExtent(halfExtent: number): number {
  return Math.min(180, Math.ceil((halfExtent * 1.15 + 4) * 2) / 2);
}

export interface MiracleHighlightInstanceData {
  tileCount: number;
  ringCount: number;
}

const _mhMat = new THREE.Matrix4();
const _mhPos = new THREE.Vector3();
const _mhQuat = new THREE.Quaternion();
const _mhScale = new THREE.Vector3();
const _mhNorm = new THREE.Vector3();
const _mhCol = new THREE.Color();
const _mhEmpCol = new THREE.Color();
const _mhWhite = new THREE.Color(0xffffff);

export function buildMiracleHighlightInstances(
  state: Pick<WorldState, 'tiles' | 'miracleHighlights'> & { seaLevelCm?: number },
  mesh: TerrainMeshCache,
  tileMatrices: Float32Array,
  tileColors: Float32Array,
  tileAlphas: Float32Array,
  ringMatrices: Float32Array,
  ringColors: Float32Array,
  ringAlphas: Float32Array
): MiracleHighlightInstanceData {
  const highlights = state.miracleHighlights;
  if (!highlights || highlights.length === 0) {
    return { tileCount: 0, ringCount: 0 };
  }
  const tiles = state.tiles;
  const waterY = WATER_Y + computeSeaLevelLift(state.seaLevelCm);
  let tileCount = 0;
  let ringCount = 0;

  const sampleGroundOrWater = (wx: number, wz: number): number => {
    const cx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(wx)));
    const cz = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(wz)));
    const t = tiles[cz]?.[cx];
    if (t && isWaterTile(t)) return waterY;
    return Math.max(waterY, terrainSurfaceHeightAt(mesh, tiles, wx, wz));
  };

  for (let i = 0; i < highlights.length; i++) {
    const mh = highlights[i];
    const tNorm = Math.max(0, Math.min(1, mh.timer / Math.max(1e-3, mh.maxDuration)));
    if (tNorm <= 0) continue;
    const fade = tNorm * tNorm * (3 - 2 * tNorm);
    const tileAlpha = 0.50 * fade;
    const ringAlpha = 0.78 * fade;
    _mhCol.set(mh.color || '#fde047');

    const emitTile = (tx: number, ty: number): void => {
      if (tileCount >= MAX_MIRACLE_TILES) return;
      if (tx < 0 || tx >= MAP_SIZE || ty < 0 || ty >= MAP_SIZE) return;
      const lx = tx + 0.5;
      const lz = ty + 0.5;
      const y = sampleGroundOrWater(lx, lz) + 0.045;
      const hx = sampleGroundOrWater(lx + 0.2, lz) - sampleGroundOrWater(lx - 0.2, lz);
      const hz = sampleGroundOrWater(lx, lz + 0.2) - sampleGroundOrWater(lx, lz - 0.2);
      _mhNorm.set(-hx, 0.4, -hz).normalize();
      _mhQuat.setFromUnitVectors(_UP, _mhNorm);
      _mhPos.set(lx, y, lz);
      _mhScale.set(1, 1, 1);
      _mhMat.compose(_mhPos, _mhQuat, _mhScale);
      _mhMat.toArray(tileMatrices, tileCount * 16);
      const cOff = tileCount * 3;
      tileColors[cOff] = _mhCol.r;
      tileColors[cOff + 1] = _mhCol.g;
      tileColors[cOff + 2] = _mhCol.b;
      tileAlphas[tileCount] = tileAlpha;
      tileCount++;
    };

    if (mh.tiles && mh.tiles.length > 0) {
      for (let k = 0; k < mh.tiles.length && tileCount < MAX_MIRACLE_TILES; k++) {
        emitTile(mh.tiles[k].x, mh.tiles[k].y);
      }
    } else {
      const r = Math.max(0.5, mh.radius);
      const x0 = Math.max(0, Math.floor(mh.x - r));
      const x1 = Math.min(MAP_SIZE - 1, Math.ceil(mh.x + r));
      const y0 = Math.max(0, Math.floor(mh.y - r));
      const y1 = Math.min(MAP_SIZE - 1, Math.ceil(mh.y + r));
      for (let ty = y0; ty <= y1 && tileCount < MAX_MIRACLE_TILES; ty++) {
        for (let tx = x0; tx <= x1 && tileCount < MAX_MIRACLE_TILES; tx++) {
          if (Math.hypot(tx + 0.5 - mh.x, ty + 0.5 - mh.y) <= r + 0.25) {
            emitTile(tx, ty);
          }
        }
      }
    }

    if (ringCount < MAX_MIRACLE_RINGS) {
      const ry = sampleGroundOrWater(mh.x, mh.y) + 0.055;
      const rScale = Math.max(0.5, mh.radius) * (0.9 + 0.15 * (1 - tNorm));
      _mhQuat.identity();
      _mhPos.set(mh.x, ry, mh.y);
      _mhScale.set(rScale, 1, rScale);
      _mhMat.compose(_mhPos, _mhQuat, _mhScale);
      _mhMat.toArray(ringMatrices, ringCount * 16);
      const cOff = ringCount * 3;
      ringColors[cOff] = _mhCol.r;
      ringColors[cOff + 1] = _mhCol.g;
      ringColors[cOff + 2] = _mhCol.b;
      ringAlphas[ringCount] = ringAlpha;
      ringCount++;
      if (mh.empowered && ringCount < MAX_MIRACLE_RINGS) {
        const pulseScale = rScale * (1.18 + 0.06 * Math.sin((1 - tNorm) * Math.PI * 3));
        _mhScale.set(pulseScale, 1, pulseScale);
        _mhMat.compose(_mhPos, _mhQuat, _mhScale);
        _mhMat.toArray(ringMatrices, ringCount * 16);
        _mhEmpCol.copy(_mhCol).lerp(_mhWhite, 0.35);
        const eOff = ringCount * 3;
        ringColors[eOff] = _mhEmpCol.r;
        ringColors[eOff + 1] = _mhEmpCol.g;
        ringColors[eOff + 2] = _mhEmpCol.b;
        ringAlphas[ringCount] = ringAlpha * 0.65;
        ringCount++;
      }
    }
  }

  return { tileCount, ringCount };
}
