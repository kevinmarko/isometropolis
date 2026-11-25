/**
 * 3D data overlays (ux-tooling): traffic heatmap on roads, land value and pollution tints on terrain.
 *
 * Deliberately NOT part of the chunk pipeline: one transparent, vertex-coloured draped mesh per overlay is
 * rebuilt on a timer (colours change slowly) and whenever the toggles change. Heights come from
 * `terrainSurfaceHeightAt`, so tints follow the lifted hills; road ribbons ride bridges/highway decks.
 * Everything is `depthWrite:false` with a polygon offset, so buildings and cars still occlude it correctly.
 *
 * Tune: OVERLAY_REFRESH_SEC (rebuild period), TERRAIN_LIFT / ROAD_LIFT_3D, ROAD_INSET, the *_ALPHA constants
 * and the colour ramps below.
 */
import * as THREE from 'three';
import { MAP_SIZE, Tile } from '../types.ts';
import type { TerrainMeshCache } from '../render/terrainMesh.ts';
import { BRIDGE_DECK_Y, HIGHWAY_DECK_H, groundHeightAt, isWaterTile } from './coords3d.ts';
import { isNaturalTile, naturalTileSurface, terrainSurfaceHeightAt } from './terrainField.ts';

export type DataOverlayId = 'traffic' | 'landValue' | 'pollution';
export type DataOverlayFlags = Record<DataOverlayId, boolean>;

export const OVERLAY_REFRESH_SEC = 1.5;
/**
 * `renderDirtyVersion` bumps on every sim macro tick (0.34 s at 3x speed), not only on edits, so a version change
 * alone may trigger a rebuild at most this often. Toggling a layer or moving the view far still rebuilds at once.
 */
export const OVERLAY_VERSION_MIN_SEC = 0.5;
/**
 * Land value and pollution change slowly and a tint rebuild is the expensive one, so tints refresh on their own
 * slower clock: periodically every TINT_REFRESH_SEC, on a version change at most every TINT_VERSION_MIN_SEC.
 */
export const TINT_REFRESH_SEC = 10;
export const TINT_VERSION_MIN_SEC = 3;
/**
 * Main-thread budget (ms) per frame for building tints. A land-value tint costs ~60 ms on the showcase city (70% of
 * it terrain-surface evaluation), so it is built a few rows per frame and swapped in when complete, instead of in
 * one frame-long hitch. The previous tint stays visible meanwhile.
 */
export const TINT_SLICE_MS = 3;
export const TERRAIN_LIFT = 0.035;
export const ROAD_LIFT_3D = 0.045;
/** Road ribbons stay this far (tile units) off tile edges that do not continue into another road tile. */
export const ROAD_INSET = 0.12;
export const TINT_ALPHA = 0.45;
/** Tiles whose corner heights differ by less than this stay a single quad (no 2x2 sub-grid). */
export const FLAT_EPS = 0.06;
/** Terrain tints only cover tiles within this many tiles of the view centre (rebuilt when the view moves far). */
export const TINT_RADIUS = 44;
export const TINT_RECENTRE = 14;
export const ROAD_ALPHA = 0.82;

// ---------------------------------------------------------------- colour ramps (pure, exported for tests)
type RGB = [number, number, number];
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function ramp(stops: Array<[number, RGB]>, v: number): RGB {
  const x = Math.max(0, Math.min(1, v));
  for (let i = 1; i < stops.length; i++) {
    if (x <= stops[i][0]) {
      const [p0, c0] = stops[i - 1];
      const [p1, c1] = stops[i];
      const t = (x - p0) / Math.max(1e-6, p1 - p0);
      return [lerp(c0[0], c1[0], t), lerp(c0[1], c1[1], t), lerp(c0[2], c1[2], t)];
    }
  }
  return stops[stops.length - 1][1];
}

/** Traffic load 0..1 -> green / amber / red. */
export function trafficColor(v: number): RGB {
  return ramp([[0, [0.13, 0.77, 0.37]], [0.38, [0.92, 0.7, 0.03]], [0.68, [0.94, 0.27, 0.27]], [1, [0.62, 0.05, 0.2]]], v);
}
/** Land value 0..1 -> brown / teal / violet, matching the 2D legend. */
export function landValueColor(v: number): RGB {
  return ramp([[0, [0.7, 0.33, 0.04]], [0.35, [0.85, 0.65, 0.2]], [0.52, [0.22, 0.74, 0.97]], [1, [0.66, 0.33, 0.97]]], v);
}
/** Pollution 0..1 -> clear / sickly yellow / smoggy brown. */
export function pollutionColor(v: number): RGB {
  return ramp([[0, [0.75, 0.85, 0.2]], [0.5, [0.7, 0.5, 0.12]], [1, [0.36, 0.14, 0.3]]], v);
}

const ROAD_STRUCTURES = new Set<string>([
  'road',
  'bridge',
  'drawbridge',
  'roundabout',
  'toll_booth',
  'gate',
  'highway_ramp',
  'highway_interchange',
]);

export function isOverlayRoadTile(t: Tile | undefined | null): boolean {
  if (!t) return false;
  if (t.isTunnel && !t.tunnelTube?.isPortal) return false;
  return ROAD_STRUCTURES.has(t.structure) || t.elevatedDeck?.kind === 'highway';
}

export interface OverlayGeometryData {
  positions: Float32Array;
  colors: Float32Array; // RGBA
  indices: Uint32Array;
  tileCount: number;
}

class Builder {
  pos: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  tiles = 0;
  vert(x: number, y: number, z: number, c: RGB, a: number): number {
    this.pos.push(x, y, z);
    this.col.push(c[0], c[1], c[2], a);
    return this.pos.length / 3 - 1;
  }
  finish(): OverlayGeometryData {
    return {
      positions: new Float32Array(this.pos),
      colors: new Float32Array(this.col),
      indices: new Uint32Array(this.idx),
      tileCount: this.tiles,
    };
  }
}

function roadHeight(mesh: TerrainMeshCache, tiles: Tile[][], t: Tile, x: number, z: number): number {
  const g = terrainSurfaceHeightAt(mesh, tiles, x, z);
  if (t.structure === 'bridge' || t.structure === 'drawbridge') return Math.max(g, BRIDGE_DECK_Y) + ROAD_LIFT_3D;
  if (t.elevatedDeck?.kind === 'highway' || t.structure === 'highway_ramp') return g + HIGHWAY_DECK_H + ROAD_LIFT_3D;
  return g + ROAD_LIFT_3D;
}

/** Traffic heat ribbons: one inset quad per road tile, joined to neighbouring road tiles. */
export function buildTrafficGeometry(tiles: Tile[][], mesh: TerrainMeshCache): OverlayGeometryData {
  const b = new Builder();
  for (let ty = 0; ty < MAP_SIZE; ty++) {
    const row = tiles[ty];
    if (!row) continue;
    for (let tx = 0; tx < MAP_SIZE; tx++) {
      const t = row[tx];
      if (!isOverlayRoadTile(t) || t.trafficLoad === undefined) continue;
      const load = Math.max(0, Math.min(100, t.trafficLoad)) / 100;
      const c = trafficColor(load);
      const a = ROAD_ALPHA * (0.55 + 0.45 * Math.min(1, load * 2.2 + 0.25));
      const nW = isOverlayRoadTile(tiles[ty]?.[tx - 1]);
      const nE = isOverlayRoadTile(tiles[ty]?.[tx + 1]);
      const nN = isOverlayRoadTile(tiles[ty - 1]?.[tx]);
      const nS = isOverlayRoadTile(tiles[ty + 1]?.[tx]);
      const x0 = tx + (nW ? 0 : ROAD_INSET);
      const x1 = tx + 1 - (nE ? 0 : ROAD_INSET);
      const z0 = ty + (nN ? 0 : ROAD_INSET);
      const z1 = ty + 1 - (nS ? 0 : ROAD_INSET);
      const i0 = b.vert(x0, roadHeight(mesh, tiles, t, x0, z0), z0, c, a);
      const i1 = b.vert(x1, roadHeight(mesh, tiles, t, x1, z0), z0, c, a);
      const i2 = b.vert(x1, roadHeight(mesh, tiles, t, x1, z1), z1, c, a);
      const i3 = b.vert(x0, roadHeight(mesh, tiles, t, x0, z1), z1, c, a);
      b.idx.push(i0, i3, i2, i0, i2, i1);
      b.tiles++;
    }
  }
  return b.finish();
}

/** Value (0..1) used by a terrain tint at tile (tx,ty), or NaN for tiles that carry no tint (water / off map). */
export function tintValue(t: Tile | undefined | null, kind: 'landValue' | 'pollution'): number {
  if (!t || isWaterTile(t) || t.elevation <= 0) return NaN;
  return kind === 'landValue' ? (t.landValue ?? 40) / 100 : (t.pollution ?? 0) / 100;
}

/**
 * Smooth terrain tint: every grid corner takes the mean of the (up to four) land tiles touching it, so the tint
 * reads as a continuous field rather than 1-tile blocks. Sloped tiles get a 2x2 sub-grid so the tint hugs hills.
 */
export interface TileWindow {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Height sampler for one tile in tile-local (u, w) in 0..1. Builds the tile's terrain surface ONCE and interpolates
 * it exactly like terrainSurfaceHeightAt, which would otherwise rebuild naturalTileSurface on every call (that was
 * ~417 ms per land-value rebuild on the showcase city).
 */
function tileHeightSampler(mesh: TerrainMeshCache, tiles: Tile[][], tx: number, ty: number): (u: number, w: number) => number {
  if (!isNaturalTile(mesh, tiles[ty]?.[tx])) return (u, w) => groundHeightAt(mesh, tiles, tx + u, ty + w);
  const s = naturalTileSurface(mesh, tiles, tx, ty);
  return (u, w) => {
    const fx = Math.max(0, Math.min(1, u)) * s.sub;
    const fz = Math.max(0, Math.min(1, w)) * s.sub;
    const i = Math.min(s.sub - 1, Math.floor(fx));
    const j = Math.min(s.sub - 1, Math.floor(fz));
    const uu = fx - i;
    const vv = fz - j;
    const a = s.sample(i, j);
    const b = s.sample(i + 1, j);
    const c = s.sample(i + 1, j + 1);
    const d = s.sample(i, j + 1);
    if (s.diag00_11) return uu <= vv ? a + (d - a) * vv + (c - d) * uu : a + (b - a) * uu + (c - b) * vv;
    if (uu + vv <= 1) return a + (b - a) * uu + (d - a) * vv;
    return c + (d - c) * (1 - uu) + (b - c) * (1 - vv);
  };
}

/** Builds the tint synchronously (tests, tools). The renderer uses `tintGeometryJob` to spread it over frames. */
export function buildTintGeometry(
  tiles: Tile[][],
  mesh: TerrainMeshCache,
  kind: 'landValue' | 'pollution',
  win?: TileWindow
): OverlayGeometryData {
  const job = tintGeometryJob(tiles, mesh, kind, win);
  let r = job.next();
  while (!r.done) r = job.next();
  return r.value;
}

/** Same as buildTintGeometry, but yields after every tile row so the caller can stop at a frame budget. */
export function* tintGeometryJob(
  tiles: Tile[][],
  mesh: TerrainMeshCache,
  kind: 'landValue' | 'pollution',
  win?: TileWindow
): Generator<void, OverlayGeometryData, void> {
  const b = new Builder();
  const N = MAP_SIZE;
  const wx0 = Math.max(0, win?.x0 ?? 0);
  const wx1 = Math.min(N - 1, win?.x1 ?? N - 1);
  const wy0 = Math.max(0, win?.y0 ?? 0);
  const wy1 = Math.min(N - 1, win?.y1 ?? N - 1);
  // Only the window plus a one-tile ring (corner averaging reads neighbours) is ever read.
  const vals = new Float32Array(N * N).fill(NaN);
  for (let y = Math.max(0, wy0 - 1); y <= Math.min(N - 1, wy1 + 1); y++) {
    for (let x = Math.max(0, wx0 - 1); x <= Math.min(N - 1, wx1 + 1); x++) vals[y * N + x] = tintValue(tiles[y]?.[x], kind);
  }
  const ramp3 = kind === 'landValue' ? landValueColor : pollutionColor;
  const cornerVal = (cx: number, cy: number): number => {
    let s = 0;
    let n = 0;
    for (let dy = -1; dy <= 0; dy++) {
      for (let dx = -1; dx <= 0; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= N || y >= N) continue;
        const v = vals[y * N + x];
        if (v === v) {
          s += v;
          n++;
        }
      }
    }
    return n ? s / n : NaN;
  };
  const alphaFor = (v: number): number => (kind === 'pollution' ? TINT_ALPHA * Math.min(1, v * 1.6) : TINT_ALPHA);
  for (let ty = wy0; ty <= wy1; ty++) {
    for (let tx = wx0; tx <= wx1; tx++) {
      const v0 = vals[ty * N + tx];
      if (v0 !== v0) continue;
      const cv = [cornerVal(tx, ty), cornerVal(tx + 1, ty), cornerVal(tx + 1, ty + 1), cornerVal(tx, ty + 1)].map((v) => (v === v ? v : v0));
      if (kind === 'pollution' && Math.max(...cv) < 0.03) continue;
      const hAt = tileHeightSampler(mesh, tiles, tx, ty);
      const h = [hAt(0, 0), hAt(1, 0), hAt(1, 1), hAt(0, 1)];
      const flat = Math.max(...h) - Math.min(...h) < FLAT_EPS;
      const push = (u: number, w: number, v: number, y: number): number => {
        const c = ramp3(v);
        return b.vert(tx + u, y + TERRAIN_LIFT, ty + w, c, alphaFor(v));
      };
      if (flat) {
        const i0 = push(0, 0, cv[0], h[0]);
        const i1 = push(1, 0, cv[1], h[1]);
        const i2 = push(1, 1, cv[2], h[2]);
        const i3 = push(0, 1, cv[3], h[3]);
        b.idx.push(i0, i3, i2, i0, i2, i1);
      } else {
        const ids: number[] = [];
        for (let j = 0; j < 3; j++) {
          for (let i = 0; i < 3; i++) {
            const u = i / 2;
            const w = j / 2;
            const v = lerp(lerp(cv[0], cv[1], u), lerp(cv[3], cv[2], u), w);
            ids.push(push(u, w, v, hAt(u, w)));
          }
        }
        for (let j = 0; j < 2; j++) {
          for (let i = 0; i < 2; i++) {
            const a = ids[j * 3 + i];
            const bb = ids[j * 3 + i + 1];
            const c = ids[(j + 1) * 3 + i + 1];
            const d = ids[(j + 1) * 3 + i];
            b.idx.push(a, d, c, a, c, bb);
          }
        }
      }
      b.tiles++;
    }
    yield; // row done: the caller may stop here and resume next frame
  }
  return b.finish();
}

function makeMaterial(): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    depthTest: true,
    fog: false,
    toneMapped: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  return m;
}

interface Layer {
  id: DataOverlayId;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  lastBuildSec: number;
  lastVersion: number;
  lastTiles: unknown;
  wasOn: boolean;
  cx: number;
  cz: number;
  /** In-progress time-sliced tint build (null when idle). */
  job: Generator<void, OverlayGeometryData, void> | null;
  /** True once the layer has geometry to show (it only fades in then). */
  hasGeo: boolean;
}

export class DataOverlays3D {
  public readonly group = new THREE.Group();
  private readonly layers: Layer[] = [];
  private updateOrder: Layer[] = [];
  /** Main-thread ms spent on overlay geometry in the most recent update() that did any (all layers, incl. tint slices). */
  public lastBuildMs = 0;
  /** Per-frame tint build budget (ms); see TINT_SLICE_MS. One tint row per update is built regardless, so jobs finish. */
  public tintSliceMs = TINT_SLICE_MS;
  private lastNowSec = -1;

  constructor(scene: THREE.Scene) {
    this.group.name = 'data-overlays-3d';
    for (const id of ['landValue', 'pollution', 'traffic'] as DataOverlayId[]) {
      const mat = makeMaterial();
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
      mesh.name = `overlay-${id}`;
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = id === 'traffic' ? 20 : 10;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this.group.add(mesh);
      this.layers.push({ id, mesh, mat, lastBuildSec: -1e9, lastVersion: -1, lastTiles: null, wasOn: false, cx: -1e9, cz: -1e9, job: null, hasGeo: false });
    }
    this.updateOrder = [...this.layers].sort((a, b) => Number(b.id === 'traffic') - Number(a.id === 'traffic'));
    scene.add(this.group);
  }

  private apply(layer: Layer, data: OverlayGeometryData): void {
    const g = layer.mesh.geometry;
    g.dispose();
    const ng = new THREE.BufferGeometry();
    ng.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    ng.setAttribute('color', new THREE.BufferAttribute(data.colors, 4));
    ng.setIndex(new THREE.BufferAttribute(data.indices, 1));
    layer.mesh.geometry = ng;
    layer.hasGeo = true;
  }

  /** Call once per frame before rendering. `nowSec` is wall-clock seconds. */
  public update(
    tiles: Tile[][],
    mesh: TerrainMeshCache,
    renderVersion: number,
    flags: DataOverlayFlags,
    nowSec: number,
    dtSec: number,
    centreX = MAP_SIZE / 2,
    centreZ = MAP_SIZE / 2
  ): void {
    // Fade on our own wall clock (rAF dt can be negative/clamped on slow frames): ~120 ms to full.
    const dt = this.lastNowSec < 0 ? 1 : Math.max(0, Math.min(0.5, nowSec - this.lastNowSec));
    this.lastNowSec = nowSec;
    void dtSec;
    let buildMs = 0;
    let built = false;
    const deadline = performance.now() + this.tintSliceMs; // shared by all tint layers this frame
    let tintProgressed = false; // one row per frame is guaranteed overall (not per layer), so jobs always finish
    // Traffic first: its ~3 ms synchronous rebuild then counts against the frame budget the tints share.
    for (const layer of this.updateOrder) {
      const on = flags[layer.id];
      const target = on && layer.hasGeo ? 1 : 0;
      const fade = Math.max(0, Math.min(1, layer.mat.opacity + (target - layer.mat.opacity) * Math.min(1, dt * 9)));
      layer.mat.opacity = Math.abs(fade - target) < 0.01 ? target : fade;
      layer.mesh.visible = layer.mat.opacity > 0.01;
      if (!on) {
        layer.wasOn = false;
        layer.job = null;
        continue;
      }
      const tint = layer.id !== 'traffic';
      const since = nowSec - layer.lastBuildSec;
      const stale =
        !layer.wasOn ||
        layer.lastTiles !== tiles ||
        (layer.lastVersion !== renderVersion && since >= (tint ? TINT_VERSION_MIN_SEC : OVERLAY_VERSION_MIN_SEC)) ||
        (tint && Math.hypot(centreX - layer.cx, centreZ - layer.cz) > TINT_RECENTRE) ||
        since >= (tint ? TINT_REFRESH_SEC : OVERLAY_REFRESH_SEC);
      if (stale) {
        // Stamp the request now so a build in progress is not restarted every frame.
        layer.lastBuildSec = nowSec;
        layer.lastVersion = renderVersion;
        layer.lastTiles = tiles;
        layer.cx = centreX;
        layer.cz = centreZ;
        layer.wasOn = true;
        if (tint) {
          layer.job = tintGeometryJob(tiles, mesh, layer.id as 'landValue' | 'pollution', {
            x0: Math.floor(centreX - TINT_RADIUS),
            x1: Math.ceil(centreX + TINT_RADIUS),
            y0: Math.floor(centreZ - TINT_RADIUS),
            y1: Math.ceil(centreZ + TINT_RADIUS),
          });
        } else {
          const t0 = performance.now();
          this.apply(layer, buildTrafficGeometry(tiles, mesh)); // ~3 ms: not worth slicing
          buildMs += performance.now() - t0;
          built = true;
          tintProgressed = true; // this frame already paid for traffic: tints only use what budget is left
        }
      }
      if (layer.job && (!tintProgressed || performance.now() < deadline)) {
        const t0 = performance.now();
        tintProgressed = true;
        let r = layer.job.next();
        while (!r.done && performance.now() < deadline) r = layer.job.next();
        if (r.done) {
          this.apply(layer, r.value);
          layer.job = null;
        }
        buildMs += performance.now() - t0;
        built = true;
      }
    }
    if (built) this.lastBuildMs = buildMs;
  }

  /** Vertex count of an overlay's current mesh (debug / tests). */
  public triangleCount(id: DataOverlayId): number {
    const l = this.layers.find((x) => x.id === id);
    const idx = l?.mesh.geometry.index;
    return idx ? idx.count / 3 : 0;
  }

  public dispose(): void {
    for (const l of this.layers) {
      l.mesh.geometry.dispose();
      l.mat.dispose();
    }
    this.group.removeFromParent();
    this.group.clear();
    this.layers.length = 0;
    this.updateOrder = [];
  }
}
