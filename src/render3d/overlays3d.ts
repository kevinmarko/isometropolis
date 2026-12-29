/**
 * 3D data overlays (ux-tooling): traffic heatmap on roads, land value and pollution tints on terrain.
 *
 * Deliberately NOT part of the chunk pipeline: one transparent, vertex-coloured draped mesh per overlay is
 * rebuilt on a timer (colours change slowly) and whenever the toggles change. Heights come from
 * `terrainSurfaceHeightAt`, so tints follow the lifted hills; road ribbons ride bridges/highway decks.
 * Everything is `depthWrite:false` with a polygon offset, so buildings and cars still occlude it correctly.
 *
 * Traffic and Gaps do not scan the 65k-tile map on every rebuild: `update()` takes the WorldState as a dirty source,
 * and those layers then walk the cached road / travel / building lists of overlayTileIndex.ts, skip a due rebuild
 * when nothing that shapes their geometry changed, and rewrite only the colours when just road loads moved.
 * The geometry is identical to the whole-map builders (`buildTrafficGeometry`, `buildNetworkGapsGeometry`), which stay
 * as the reference and as the path used when no source is passed (src/__tests__/overlayIndexedBuild.test.ts).
 *
 * Tune: OVERLAY_REFRESH_SEC (rebuild period), TERRAIN_LIFT / ROAD_LIFT_3D, ROAD_INSET, the *_ALPHA constants
 * and the colour ramps below.
 */
import * as THREE from 'three';
import { MAP_SIZE, Tile, type TileTourismMetric, type WorldContext } from '../types.ts';
import { GEO_BLOCKS, GEO_BLOCK_SHIFT, type TerrainMeshCache } from '../render/terrainMesh.ts';
import { getMultiTileSize, isMultiTilePrimary } from '../sim/constants.ts';
import { ROAD_LIFT, WATER_Y, isWaterTile } from './coords3d.ts';
import { BUSY_TRAFFIC_LOAD, CONGESTED_TRAFFIC_LOAD } from '../sim/trafficThresholds.ts';
import { type LensData, type PreparedLens, isAllTraffic, lensLoadFast, prepareLens } from '../sim/trafficLens.ts';
import { findNetworkGaps, type NetworkGaps } from '../sim/networkDiagnostics.ts';
import {
  buildRentContext,
  coverageGapColor,
  parkingPressureColor,
  telecomSignalColor,
  rentColor,
  tileCoverageGapScore,
  tileParkingPressureScore,
  tileTelecomSignalScore,
  tileRentScore,
  tileResourceTint,
  type RentContext,
} from '../sim/heatmapMetrics.ts';
import { OVERLAY_ROAD_STRUCTURES, OverlayTileIndex, findNetworkGapsIndexed, type OverlayDirtySource } from './overlayTileIndex.ts';
import { overpassLift } from './roads/overpassGeometry.ts';
import { getCloverleafPaths, getRoadDeckHeightAt, type Vec3 } from './roads/splines.ts';
import { liveTileKey, surfaceKey, terrainSurfaceHeightAt, tileFlags, tileHeightSampler } from './terrainField.ts';

export type DataOverlayId = 'traffic' | 'landValue' | 'pollution' | 'tourism' | 'rent' | 'coverageGaps' | 'parking' | 'telecom' | 'resources';
export type TintOverlayId = 'landValue' | 'pollution' | 'tourism' | 'rent' | 'coverageGaps' | 'parking' | 'telecom' | 'resources';
/** `transit` (AD9) is drawn by transitOverlay3d.ts, not by DataOverlays3D. */
export type DataOverlayFlags = Record<'traffic' | 'landValue' | 'pollution', boolean> & {
  tourism?: boolean;
  rent?: boolean;
  coverageGaps?: boolean;
  parking?: boolean;
  telecom?: boolean;
  resources?: boolean;
  transit?: boolean;
  network_gaps?: boolean;
};
/** Every mesh layer: the ux-toggled data overlays plus the Gaps overlay (driven by the overlay toolbar mode). */
export type OverlayLayerId = DataOverlayId | 'network_gaps';
export type UxOverlayId = DataOverlayId | 'transit';

export const OVERLAY_REFRESH_SEC = 1.5;
/**
 * `renderDirtyVersion` bumps on every sim macro tick (0.34 s at 3x speed), not only on edits, so a version change
 * alone may trigger a rebuild at most this often. Toggling a layer or moving the view far still rebuilds at once.
 */
export const OVERLAY_VERSION_MIN_SEC = 0.5;
/**
 * With a dirty-tile source (see `DataOverlays3D.update`) the Traffic and Gaps layers skip a due rebuild when nothing
 * that feeds their geometry changed. Every this many seconds they re-classify the whole map:
 * a safety net for writers that change tiles without `markTileDirty` (it rebuilds only if it finds a difference).
 */
export const OVERLAY_BACKSTOP_SEC = 8;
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
/**
 * Transit coverage (0..100) below which a jammed street counts as unserved: the traffic heatmap stripes it white,
 * meaning "a bus or tram line here would take cars off this road". Same threshold as the 2D overlay's coverage dot.
 */
export const TRANSIT_SERVED_COVERAGE = 30;
const STRIPE_RGB: RGB = [1, 1, 1];
const STRIPE_ALPHA = 0.85;
/** Stripe pitch and width (tiles, measured along x + z) and lift over the heat quad (avoids z-fighting). */
const STRIPE_PITCH = 0.3;
const STRIPE_W = 0.1;
const STRIPE_LIFT = 0.004;

/** A jammed surface street with little or no transit nearby (gets the white "needs transit" stripes). */
export function needsTransit(t: Tile): boolean {
  return (
    (t.trafficLoad ?? 0) >= CONGESTED_TRAFFIC_LOAD &&
    (t.transitCoverage ?? 0) < TRANSIT_SERVED_COVERAGE &&
    t.roadStyle !== 'highway' &&
    !t.isTunnel &&
    !t.elevatedDeck &&
    t.structure !== 'highway_ramp' &&
    t.structure !== 'highway_interchange'
  );
}

/** Clips a convex polygon (flat x, z pairs) to the half-plane s * (x + z) >= s * c. */
function clipDiag(poly: number[], c: number, s: 1 | -1): number[] {
  const out: number[] = [];
  const n = poly.length / 2;
  for (let i = 0; i < n; i++) {
    const ax = poly[i * 2];
    const az = poly[i * 2 + 1];
    const bx = poly[((i + 1) % n) * 2];
    const bz = poly[((i + 1) % n) * 2 + 1];
    const da = s * (ax + az - c);
    const db = s * (bx + bz - c);
    if (da >= 0) out.push(ax, az);
    if ((da >= 0) !== (db >= 0)) {
      const t = da / (da - db);
      out.push(ax + (bx - ax) * t, az + (bz - az) * t);
    }
  }
  return out;
}

/** Diagonal white stripes over the rectangle [x0, x1] x [z0, z1], following the road surface. */
function emitStripes(b: Builder, x0: number, z0: number, x1: number, z1: number, h: (x: number, z: number) => number): void {
  const rect = [x0, z0, x1, z0, x1, z1, x0, z1];
  const lo = x0 + z0;
  const hi = x1 + z1;
  for (let u = lo + STRIPE_PITCH * 0.5; u < hi; u += STRIPE_PITCH) {
    const band = clipDiag(clipDiag(rect, u, 1), u + STRIPE_W, -1);
    const n = band.length / 2;
    if (n < 3) continue;
    const base = b.vert(band[0], h(band[0], band[1]) + STRIPE_LIFT, band[1], STRIPE_RGB, STRIPE_ALPHA);
    for (let i = 1; i < n; i++) b.vert(band[i * 2], h(band[i * 2], band[i * 2 + 1]) + STRIPE_LIFT, band[i * 2 + 1], STRIPE_RGB, STRIPE_ALPHA);
    for (let i = 1; i < n - 1; i++) b.idx.push(base, base + i + 1, base + i);
  }
}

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
  return ramp(
    [
      [0, [0.13, 0.77, 0.37]],
      [BUSY_TRAFFIC_LOAD / 100, [0.92, 0.7, 0.03]],
      [CONGESTED_TRAFFIC_LOAD / 100, [0.94, 0.27, 0.27]],
      [1, [0.62, 0.05, 0.2]],
    ],
    v
  );
}
/** Land value 0..1 -> bronze / ochre / cyan / violet, keeping rural neutral land restrained. */
export function landValueColor(v: number): RGB {
  return ramp([[0, [0.68, 0.30, 0.06]], [0.38, [0.76, 0.58, 0.22]], [0.62, [0.16, 0.74, 0.96]], [1, [0.66, 0.30, 0.98]]], v);
}
/** Pollution 0..1 -> luminous hazard amber -> burnt orange -> vivid magenta-crimson. */
export function pollutionColor(v: number): RGB {
  return ramp([[0, [0.95, 0.78, 0.22]], [0.45, [0.96, 0.42, 0.14]], [1, [0.92, 0.18, 0.56]]], v);
}
/** Tourism footfall 0..1 -> Mint-Aqua -> Sunlit Gold -> Sunset Coral -> Radiant Magenta-Rose. */
export function tourismFootfallColor(v: number): RGB {
  return ramp(
    [
      [0, [0.20, 0.83, 0.72]],
      [0.33, [0.96, 0.78, 0.26]],
      [0.66, [0.96, 0.43, 0.30]],
      [1, [0.90, 0.18, 0.48]],
    ],
    v
  );
}

const ROAD_STRUCTURES = OVERLAY_ROAD_STRUCTURES;

/** True when tile (tx, ty) of a highway_interchange carries the upper flyover deck. */
function interchangeTileCarriesUpperDeck(t: Tile, tx: number, ty: number): boolean {
  const w = t.multiTileSize?.w ?? (t.multiTileOrigin ? getMultiTileSize(t).w : 1);
  const h = t.multiTileSize?.h ?? (t.multiTileOrigin ? getMultiTileSize(t).h : 1);
  if (w <= 1 && h <= 1) return true;
  const ox = t.multiTileOrigin?.x ?? tx;
  const oy = t.multiTileOrigin?.y ?? ty;
  const dir = t.elevatedDeck?.roadDir ?? t.roadDir ?? 4;
  const upperNS = dir === 0 || dir === 4;
  const ag = t.elevatedDeck?.atGrade;
  if (ag) return upperNS ? tx === ag.x : ty === ag.y;
  if (upperNS) {
    const lo = ox + Math.floor((w - 1) / 2);
    const hi = ox + Math.floor(w / 2);
    return tx >= lo && tx <= hi;
  }
  const lo = oy + Math.floor((h - 1) / 2);
  const hi = oy + Math.floor(h / 2);
  return ty >= lo && ty <= hi;
}

/** True when tile (tx, ty) of a highway_interchange carries the lower at-grade cross-road. */
function interchangeTileCarriesLowerRoad(t: Tile, tx: number, ty: number): boolean {
  const w = t.multiTileSize?.w ?? (t.multiTileOrigin ? getMultiTileSize(t).w : 1);
  const h = t.multiTileSize?.h ?? (t.multiTileOrigin ? getMultiTileSize(t).h : 1);
  if (w <= 1 && h <= 1) return false;
  const ox = t.multiTileOrigin?.x ?? tx;
  const oy = t.multiTileOrigin?.y ?? ty;
  const dir = t.elevatedDeck?.roadDir ?? t.roadDir ?? 4;
  const upperNS = dir === 0 || dir === 4;
  const ag = t.elevatedDeck?.atGrade;
  if (ag) {
    if (upperNS ? ty !== ag.y : tx !== ag.x) return false;
    if (ag.stem === undefined) return true;
    return ag.stem > 0 ? (upperNS ? tx >= ag.x : ty >= ag.y) : upperNS ? tx <= ag.x : ty <= ag.y;
  }
  if (upperNS) {
    const lo = oy + Math.floor((h - 1) / 2);
    const hi = oy + Math.floor(h / 2);
    return ty >= lo && ty <= hi;
  }
  const lo = ox + Math.floor((w - 1) / 2);
  const hi = ox + Math.floor(w / 2);
  return tx >= lo && tx <= hi;
}

const TUNNEL_CELL_ALPHA = 0.5;

export function isOverlayRoadTile(t: Tile | undefined | null): boolean {
  if (!t) return false;
  if (t.structure === 'highway_interchange') {
    const tx = Number.isFinite(t.x) ? t.x : 0;
    const ty = Number.isFinite(t.y) ? t.y : 0;
    return interchangeTileCarriesUpperDeck(t, tx, ty) || interchangeTileCarriesLowerRoad(t, tx, ty);
  }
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

const DECK_OVERLAY_LIFT = ROAD_LIFT_3D - ROAD_LIFT;

export function roadHeight(mesh: TerrainMeshCache, tiles: Tile[][], t: Tile, x: number, z: number): number {
  const tx = Number.isFinite(t.x) ? t.x : Math.floor(x);
  const ty = Number.isFinite(t.y) ? t.y : Math.floor(z);
  const sx = Math.max(tx + 1e-4, Math.min(tx + 1 - 1e-4, x));
  const sz = Math.max(ty + 1e-4, Math.min(ty + 1 - 1e-4, z));
  if (t.structure === 'bridge' || t.structure === 'drawbridge') {
    return getRoadDeckHeightAt(mesh, tiles, sx, sz, 'bridge') + DECK_OVERLAY_LIFT;
  }
  if (t.structure === 'highway_ramp' || (t.elevatedDeck?.isRamp && t.elevatedDeck.kind !== 'el_rail')) {
    return getRoadDeckHeightAt(mesh, tiles, sx, sz, 'highway') + DECK_OVERLAY_LIFT;
  }
  if (t.structure === 'highway_interchange') {
    if (interchangeTileCarriesUpperDeck(t, tx, ty)) {
      return getRoadDeckHeightAt(mesh, tiles, sx, sz, 'highway') + DECK_OVERLAY_LIFT;
    }
    return terrainSurfaceHeightAt(mesh, tiles, x, z) + ROAD_LIFT_3D;
  }
  if (t.elevatedDeck?.kind === 'highway') {
    return getRoadDeckHeightAt(mesh, tiles, sx, sz, 'highway') + DECK_OVERLAY_LIFT;
  }
  const g = terrainSurfaceHeightAt(mesh, tiles, x, z);
  const overpass = t.structure === 'road' && t.roadStyle === 'highway' ? overpassLift(tiles, sx, sz) : 0;
  return g + overpass + ROAD_LIFT_3D;
}

function emitRibbon3D(
  b: Builder,
  pts: Vec3[],
  halfW: number,
  lift: number,
  colorAt: (x: number, z: number) => [RGB, number]
): void {
  if (pts.length < 2) return;
  let prevL = -1;
  let prevR = -1;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)];
    const c = pts[Math.min(pts.length - 1, i + 1)];
    let dx = c[0] - a[0];
    let dz = c[2] - a[2];
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    const nx = -dz;
    const nz = dx;
    const [px, py, pz] = pts[i];
    const [col, alpha] = colorAt(px, pz);
    const y = py + lift;
    const L = b.vert(px + nx * halfW, y, pz + nz * halfW, col, alpha);
    const R = b.vert(px - nx * halfW, y, pz - nz * halfW, col, alpha);
    if (prevL >= 0) {
      b.idx.push(prevR, prevL, L, prevR, L, R);
    }
    prevL = L;
    prevR = R;
  }
}

/** Per-build state shared by every tile of one traffic geometry build. */
interface TrafficBuildCtx {
  b: Builder;
  tiles: Tile[][];
  mesh: TerrainMeshCache;
  loadOf: (t: Tile | undefined, tx: number, ty: number) => number | undefined;
  loadStyle: (rawLoad: number) => [RGB, number];
  /** When set, records which vertices each tile owns so a load-only change can recolour them in place. */
  rec: RecolorRec | null;
}

/** Per emitted tile / interchange: the vertex range its colour covers (see recolorTrafficGeometry). */
interface RecolorRec {
  kind: number[]; // 0 plain tile, 1 interchange
  v0: number[]; // first vertex
  vEnd: number[]; // end of the heat-coloured vertices (stripe vertices after it are white and load independent)
  tile: number[]; // packed y * MAP_SIZE + x
  dim: number[]; // 1 for tunnel cells (alpha x TUNNEL_CELL_ALPHA)
  s0: number[]; // interchange: first entry in `samples`
  samples: number[]; // interchange: packed tile each ribbon point read its load from (-1: footprint fallback), 2 vertices per sample
}

/** Frozen RecolorRec of one build. */
export interface TrafficRecolorMap {
  kind: Uint8Array;
  v0: Int32Array;
  vEnd: Int32Array;
  tile: Int32Array;
  dim: Uint8Array;
  s0: Int32Array;
  samples: Int32Array;
}

function freezeRec(r: RecolorRec): TrafficRecolorMap {
  return {
    kind: Uint8Array.from(r.kind),
    v0: Int32Array.from(r.v0),
    vEnd: Int32Array.from(r.vEnd),
    tile: Int32Array.from(r.tile),
    dim: Uint8Array.from(r.dim),
    s0: Int32Array.from(r.s0),
    samples: Int32Array.from(r.samples),
  };
}

function makeTrafficCtx(tiles: Tile[][], mesh: TerrainMeshCache, lens?: LensData | null, rec: RecolorRec | null = null): TrafficBuildCtx {
  const b = new Builder();
  /** The load a tile paints: its own trafficLoad, or (with a purpose lens) that purpose's share of the road. */
  // Resolve the lens once per build and memoise each tile's lens load (cloverleaf ribbons re-read the same tiles per vertex).
  const prepared: PreparedLens | null = prepareLens(lens);
  const lensMemo = prepared ? new Map<number, number>() : null;
  const loadOf = (t: Tile | undefined, tx: number, ty: number): number | undefined => {
    if (!t || t.trafficLoad === undefined) return undefined;
    if (!prepared) return t.trafficLoad;
    const idx = ty * MAP_SIZE + tx;
    let l = lensMemo!.get(idx);
    if (l === undefined) {
      l = lensLoadFast(prepared, t, idx);
      lensMemo!.set(idx, l);
    }
    return l;
  };
  const loadStyle = (rawLoad: number): [RGB, number] => {
    const load = Math.max(0, Math.min(100, rawLoad)) / 100;
    return [trafficColor(load), ROAD_ALPHA * (0.55 + 0.45 * Math.min(1, load * 2.2 + 0.25))];
  };
  return { b, tiles, mesh, loadOf, loadStyle, rec };
}

/** Emits the heat geometry of tile (tx, ty) if it is a painted road tile; any other tile emits nothing. */
function emitTrafficTile(c: TrafficBuildCtx, t: Tile | undefined, tx: number, ty: number): void {
  if (!t) return;
  const { b, tiles, mesh, loadOf, loadStyle, rec } = c;
  if (t.structure === 'highway_interchange') {
    const w = t.multiTileSize?.w ?? (t.multiTileOrigin ? getMultiTileSize(t).w : 1);
    const h = t.multiTileSize?.h ?? (t.multiTileOrigin ? getMultiTileSize(t).h : 1);
    if (w > 1 || h > 1) {
      if (!isMultiTilePrimary(t)) return;
      let maxLoad: number | undefined;
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          const ct = tiles[ty + dy]?.[tx + dx];
          const cl = loadOf(ct, tx + dx, ty + dy);
          if (cl !== undefined) {
            maxLoad = maxLoad === undefined ? cl : Math.max(maxLoad, cl);
          }
        }
      }
      if (maxLoad === undefined) return;
      const fallbackLoad = maxLoad;
      const v0 = b.pos.length / 3;
      const s0 = rec ? rec.samples.length : 0;
      const colorAt = (wx: number, wz: number): [RGB, number] => {
        const sx = Math.floor(wx);
        const sz = Math.floor(wz);
        const st = tiles[sz]?.[sx];
        if (rec) rec.samples.push(st && st.trafficLoad !== undefined ? sz * MAP_SIZE + sx : -1);
        return loadStyle(loadOf(st, sx, sz) ?? fallbackLoad);
      };
      const paths = getCloverleafPaths(t, mesh, tiles);
      emitRibbon3D(b, paths.upperDeck, paths.atGrade ? 0.39 : 0.84, DECK_OVERLAY_LIFT, colorAt);
      emitRibbon3D(b, paths.lowerDeck, paths.w >= 4 || paths.atGrade ? 0.37 : 0.31, DECK_OVERLAY_LIFT, colorAt);
      for (const loop of paths.loops) emitRibbon3D(b, loop, 0.17, DECK_OVERLAY_LIFT, colorAt);
      for (const slip of paths.slipConnectors) emitRibbon3D(b, slip, 0.24, DECK_OVERLAY_LIFT, colorAt);
      if (rec) {
        rec.kind.push(1);
        rec.v0.push(v0);
        rec.vEnd.push(b.pos.length / 3);
        rec.tile.push(ty * MAP_SIZE + tx);
        rec.dim.push(0);
        rec.s0.push(s0);
      }
      b.tiles++;
      return;
    }
  }
  if (!isOverlayRoadTile(t) || t.trafficLoad === undefined) return;
  const [col, a0] = loadStyle(loadOf(t, tx, ty) ?? t.trafficLoad);
  // Tunnel cells (not portals) are drawn dimmer: the load is real but the road is underground.
  const a = t.isTunnel && !t.tunnelTube?.isPortal ? a0 * TUNNEL_CELL_ALPHA : a0;
  const nW = isOverlayRoadTile(tiles[ty]?.[tx - 1]);
  const nE = isOverlayRoadTile(tiles[ty]?.[tx + 1]);
  const nN = isOverlayRoadTile(tiles[ty - 1]?.[tx]);
  const nS = isOverlayRoadTile(tiles[ty + 1]?.[tx]);
  const x0 = tx + (nW ? 0 : ROAD_INSET);
  const x1 = tx + 1 - (nE ? 0 : ROAD_INSET);
  const z0 = ty + (nN ? 0 : ROAD_INSET);
  const z1 = ty + 1 - (nS ? 0 : ROAD_INSET);
  const recV0 = b.pos.length / 3;
  const curvedProfile =
    t.structure === 'bridge' ||
    t.structure === 'drawbridge' ||
    t.structure === 'highway_ramp' ||
    Boolean(t.elevatedDeck?.isRamp && t.elevatedDeck.kind !== 'el_rail') ||
    (t.structure === 'road' && t.roadStyle === 'highway' && overpassLift(tiles, tx + 0.5, ty + 0.5) > 0);
  if (curvedProfile) {
    const sub = 4;
    const base = b.pos.length / 3;
    for (let j = 0; j <= sub; j++) {
      const zz = z0 + ((z1 - z0) * j) / sub;
      for (let i = 0; i <= sub; i++) {
        const xx = x0 + ((x1 - x0) * i) / sub;
        b.vert(xx, roadHeight(mesh, tiles, t, xx, zz), zz, col, a);
      }
    }
    const stride = sub + 1;
    for (let j = 0; j < sub; j++) {
      for (let i = 0; i < sub; i++) {
        const i0 = base + j * stride + i;
        const i1 = i0 + 1;
        const i3 = i0 + stride;
        const i2 = i3 + 1;
        b.idx.push(i0, i3, i2, i0, i2, i1);
      }
    }
  } else {
    const i0 = b.vert(x0, roadHeight(mesh, tiles, t, x0, z0), z0, col, a);
    const i1 = b.vert(x1, roadHeight(mesh, tiles, t, x1, z0), z0, col, a);
    const i2 = b.vert(x1, roadHeight(mesh, tiles, t, x1, z1), z1, col, a);
    const i3 = b.vert(x0, roadHeight(mesh, tiles, t, x0, z1), z1, col, a);
    b.idx.push(i0, i3, i2, i0, i2, i1);
  }
  if (rec) {
    rec.kind.push(0);
    rec.v0.push(recV0);
    rec.vEnd.push(b.pos.length / 3);
    rec.tile.push(ty * MAP_SIZE + tx);
    rec.dim.push(t.isTunnel && !t.tunnelTube?.isPortal ? 1 : 0);
    rec.s0.push(0);
  }
  if (!curvedProfile && needsTransit(t)) emitStripes(b, x0, z0, x1, z1, (x, z) => roadHeight(mesh, tiles, t, x, z));
  b.tiles++;
}

/**
 * Traffic heat ribbons: one inset quad per road tile (subdivided on curved ramps/bridges, ribboned on interchanges).
 * Whole-map scan: the reference the cached-list build below must match exactly.
 */
export function buildTrafficGeometry(tiles: Tile[][], mesh: TerrainMeshCache, lens?: LensData | null): OverlayGeometryData {
  const c = makeTrafficCtx(tiles, mesh, lens);
  for (let ty = 0; ty < MAP_SIZE; ty++) {
    const row = tiles[ty];
    if (!row) continue;
    for (let tx = 0; tx < MAP_SIZE; tx++) emitTrafficTile(c, row[tx], tx, ty);
  }
  return c.b.finish();
}

/**
 * Same geometry as `buildTrafficGeometry`, from a row-major list of packed tile indices (`y * MAP_SIZE + x`) that
 * contains every tile the whole-map scan would paint (the index's ROAD class is a superset; the emitter re-checks).
 */
export function buildTrafficGeometryFromList(
  tiles: Tile[][],
  mesh: TerrainMeshCache,
  lens: LensData | null | undefined,
  list: ArrayLike<number>,
  recolorOut?: { map: TrafficRecolorMap | null }
): OverlayGeometryData {
  const rec: RecolorRec | null = recolorOut
    ? { kind: [], v0: [], vEnd: [], tile: [], dim: [], s0: [], samples: [] }
    : null;
  const c = makeTrafficCtx(tiles, mesh, lens, rec);
  for (let k = 0; k < list.length; k++) {
    const p = list[k];
    const ty = Math.floor(p / MAP_SIZE);
    const tx = p - ty * MAP_SIZE;
    emitTrafficTile(c, tiles[ty]?.[tx], tx, ty);
  }
  if (recolorOut && rec) recolorOut.map = freezeRec(rec);
  return c.b.finish();
}

/**
 * Rewrites the colours of geometry built by `buildTrafficGeometryFromList` after only road loads changed (positions,
 * indices and which tiles are painted or striped are unchanged). Uses the same load and ramp functions as the build,
 * so the colours are bit-identical to a rebuild. Returns false when a tile no longer has a load (rebuild instead).
 */
export function recolorTrafficGeometry(
  tiles: Tile[][],
  lens: LensData | null | undefined,
  data: OverlayGeometryData,
  map: TrafficRecolorMap
): boolean {
  const c = makeTrafficCtx(tiles, null as unknown as TerrainMeshCache, lens);
  const { loadOf, loadStyle } = c;
  const col = data.colors;
  const styles = new Map<number, [RGB, number]>();
  const styleOf = (load: number): [RGB, number] => {
    let st = styles.get(load);
    if (!st) {
      st = loadStyle(load);
      styles.set(load, st);
    }
    return st;
  };
  const put = (v: number, st: [RGB, number], dim: boolean): void => {
    col[v * 4] = st[0][0];
    col[v * 4 + 1] = st[0][1];
    col[v * 4 + 2] = st[0][2];
    col[v * 4 + 3] = dim ? st[1] * TUNNEL_CELL_ALPHA : st[1];
  };
  for (let k = 0; k < map.kind.length; k++) {
    const p = map.tile[k];
    const ty = Math.floor(p / MAP_SIZE);
    const tx = p - ty * MAP_SIZE;
    const t = tiles[ty]?.[tx];
    if (!t) return false;
    if (map.kind[k] === 0) {
      if (t.trafficLoad === undefined) return false;
      const st = styleOf(loadOf(t, tx, ty) ?? t.trafficLoad);
      const dim = map.dim[k] === 1;
      for (let v = map.v0[k]; v < map.vEnd[k]; v++) put(v, st, dim);
    } else {
      const w = t.multiTileSize?.w ?? (t.multiTileOrigin ? getMultiTileSize(t).w : 1);
      const h = t.multiTileSize?.h ?? (t.multiTileOrigin ? getMultiTileSize(t).h : 1);
      let maxLoad: number | undefined;
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          const cl = loadOf(tiles[ty + dy]?.[tx + dx], tx + dx, ty + dy);
          if (cl !== undefined) maxLoad = maxLoad === undefined ? cl : Math.max(maxLoad, cl);
        }
      }
      if (maxLoad === undefined) return false;
      const n = (map.vEnd[k] - map.v0[k]) >> 1;
      for (let i = 0; i < n; i++) {
        const sp = map.samples[map.s0[k] + i];
        let load = maxLoad;
        if (sp >= 0) {
          const sy = Math.floor(sp / MAP_SIZE);
          load = loadOf(tiles[sy]?.[sp - sy * MAP_SIZE], sp - sy * MAP_SIZE, sy) ?? maxLoad;
        }
        const st = styleOf(load);
        put(map.v0[k] + i * 2, st, false);
        put(map.v0[k] + i * 2 + 1, st, false);
      }
    }
  }
  return true;
}

const GAP_DEAD_END: RGB = [0.96, 0.62, 0.04];
const GAP_DISCONNECTED: RGB = [0.94, 0.27, 0.27];
const GAP_ALPHA = 0.78;
const GAP_RING_W = 0.13;
const GAP_RING_LIFT = TERRAIN_LIFT + 0.02;

/** Amber markers on dead-end road tiles and red footprints under buildings with no connected road. */
export function buildNetworkGapsGeometry(tiles: Tile[][], mesh: TerrainMeshCache): OverlayGeometryData {
  return buildGapsGeometryFrom(tiles, mesh, findNetworkGaps(tiles));
}

/** The Gaps markers for an already computed set of gaps (whole-map or index based; same geometry either way). */
export function buildGapsGeometryFrom(tiles: Tile[][], mesh: TerrainMeshCache, gaps: NetworkGaps): OverlayGeometryData {
  const b = new Builder();
  const quad = (x0: number, z0: number, x1: number, z1: number, h: (x: number, z: number) => number, c: RGB): void => {
    const i0 = b.vert(x0, h(x0, z0), z0, c, GAP_ALPHA);
    const i1 = b.vert(x1, h(x1, z0), z0, c, GAP_ALPHA);
    const i2 = b.vert(x1, h(x1, z1), z1, c, GAP_ALPHA);
    const i3 = b.vert(x0, h(x0, z1), z1, c, GAP_ALPHA);
    b.idx.push(i0, i3, i2, i0, i2, i1);
    b.tiles++;
  };
  for (const d of gaps.deadEnds) {
    const t = tiles[d.y][d.x];
    quad(d.x + ROAD_INSET, d.y + ROAD_INSET, d.x + 1 - ROAD_INSET, d.y + 1 - ROAD_INSET, (x, z) => roadHeight(mesh, tiles, t, x, z), GAP_DEAD_END);
  }
  for (const d of gaps.disconnected) {
    const t = tiles[d.y][d.x];
    const size = t.multiTileOrigin ? getMultiTileSize(t) : { w: 1, h: 1 };
    // A red perimeter ring draped along the ground around the disconnected footprint.
    const x0 = d.x - GAP_RING_W;
    const z0 = d.y - GAP_RING_W;
    const x1 = d.x + size.w + GAP_RING_W;
    const z1 = d.y + size.h + GAP_RING_W;
    const hAt = (x: number, z: number): number => terrainSurfaceHeightAt(mesh, tiles, x, z) + GAP_RING_LIFT;
    quad(x0, z0, x1, z0 + GAP_RING_W * 2, hAt, GAP_DISCONNECTED);
    quad(x0, z1 - GAP_RING_W * 2, x1, z1, hAt, GAP_DISCONNECTED);
    quad(x0, z0, x0 + GAP_RING_W * 2, z1, hAt, GAP_DISCONNECTED);
    quad(x1 - GAP_RING_W * 2, z0, x1, z1, hAt, GAP_DISCONNECTED);
  }
  return b.finish();
}

/** Raw tourism activity score for one tile metric (visitors + tourism gold + tour-bus accessibility). */
function tourismMetricScore(m: TileTourismMetric): number {
  const v = Number.isFinite(m.visitors) ? Math.max(0, m.visitors) : 0;
  const g = Number.isFinite(m.goldPerTick) ? Math.max(0, m.goldPerTick) : 0;
  return v + g * 3.5 + (m.tourBusServed && (v > 0 || g > 0) ? 4 : 0);
}

/** Value (0..1) used by a terrain tint at tile (tx,ty), or NaN for tiles that carry no tint (water / off map). */
export function tintValue(
  t: Tile | undefined | null,
  kind: TintOverlayId,
  tourismMetrics?: ReadonlyMap<number, TileTourismMetric> | null,
  tourismPeak = 100,
  tileIndex?: number,
  rentCtx?: RentContext | null,
  worldCtx?: WorldContext | null
): number {
  if (!t) return NaN;
  if (kind === 'rent') return tileRentScore(t, rentCtx ?? null);
  if (kind === 'coverageGaps') return tileCoverageGapScore(t, worldCtx ?? null);
  if (kind === 'parking') return tileParkingPressureScore(t, worldCtx ?? null);
  if (kind === 'telecom') return tileTelecomSignalScore(t, worldCtx ?? null);
  if (kind === 'resources') return tileResourceTint(t) ? 1 : NaN;
  if (kind === 'tourism') {
    let m: TileTourismMetric | undefined;
    if (tourismMetrics && tourismMetrics.size > 0) {
      const idx = tileIndex !== undefined ? tileIndex : (Number.isFinite(t.y) && Number.isFinite(t.x) ? t.y * MAP_SIZE + t.x : -1);
      if (idx >= 0) m = tourismMetrics.get(idx);
      if (!m && t.multiTileOrigin) {
        m = tourismMetrics.get(t.multiTileOrigin.y * MAP_SIZE + t.multiTileOrigin.x);
      }
    }
    if ((isWaterTile(t) || t.elevation <= 0) && !m) return NaN;
    if (!m) return 0;
    const score = tourismMetricScore(m);
    if (score <= 0) return 0;
    const norm = Math.max(0, Math.min(1, score / Math.max(12, tourismPeak)));
    return Math.pow(norm, 0.72);
  }
  if (isWaterTile(t) || t.elevation <= 0) return NaN;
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

/** Heights cached per tile: the 3x3 grid (u, w) in {0, 0.5, 1}^2, row-major in w. */
const TILE_SAMPLES = 9;


/**
 * Tile surface heights kept between tint builds. Deriving them (naturalTileSurface) was ~70% of a land-value build.
 * A tile's entry is reused while
 *   - its 3x3 neighbourhood has the same natural / sand flags (zoning, roads, decks and tunnels change whether a tile
 *     is terraced; sand changes the beach profile), and
 *   - the mesh's height field has not changed near it: `mesh.blockStamp` is per 16x16 block, bumped for the blocks
 *     within the influence radius of an elevation / water / pad edit. A building or farm appearing across the map
 *     therefore leaves this window's entries alone (a global stamp was flushed by about half of all sim ticks).
 * Those are the only inputs of naturalTileSurface. Float32 storage loses nothing: the heights end up in a Float32
 * position buffer anyway. Arrays are allocated on first use (a game that never shows a tint pays nothing).
 */
export class TileHeightCache {
  private mesh: TerrainMeshCache | null = null;
  private tiles: Tile[][] | null = null;
  private heights: Float32Array | null = null;
  private keys: Int32Array | null = null;
  private stamps: Uint32Array | null = null;
  public hits = 0;
  public misses = 0;

  private ensure(): Float32Array {
    if (!this.heights) {
      this.heights = new Float32Array(MAP_SIZE * MAP_SIZE * TILE_SAMPLES);
      this.keys = new Int32Array(MAP_SIZE * MAP_SIZE).fill(-1);
      this.stamps = new Uint32Array(MAP_SIZE * MAP_SIZE);
    }
    return this.heights;
  }

  /**
   * Offset into `heightsArray` of tile (tx, ty)'s 9 samples, recomputing them when `key` (or the terrain near it)
   * changed. `key` is the caller's snapshot; the entry is stored under the key of the LIVE tiles it was computed
   * from, so a tile edited after the snapshot cannot leave heights of one state under the key of another.
   */
  public lookup(mesh: TerrainMeshCache, tiles: Tile[][], tx: number, ty: number, key: number): number {
    const heights = this.ensure();
    const keys = this.keys!;
    const stamps = this.stamps!;
    if (mesh !== this.mesh || tiles !== this.tiles) {
      this.mesh = mesh;
      this.tiles = tiles;
      keys.fill(-1);
    }
    const idx = ty * MAP_SIZE + tx;
    const o = idx * TILE_SAMPLES;
    const stamp = mesh.blockStamp[(ty >> GEO_BLOCK_SHIFT) * GEO_BLOCKS + (tx >> GEO_BLOCK_SHIFT)];
    if (keys[idx] === key && stamps[idx] === stamp) {
      this.hits++;
      return o;
    }
    this.misses++;
    const hAt = tileHeightSampler(mesh, tiles, tx, ty);
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) heights[o + j * 3 + i] = hAt(i / 2, j / 2);
    keys[idx] = liveTileKey(mesh, tiles, tx, ty);
    stamps[idx] = stamp;
    return o;
  }

  public get heightsArray(): Float32Array {
    return this.ensure();
  }
}

/** Shared by every tint layer and job (they read the same terrain). */
export const tintHeightCache = new TileHeightCache();

/** Builds the tint synchronously (tests, tools). The renderer uses `tintGeometryJob` to spread it over frames. */
export function buildTintGeometry(
  tiles: Tile[][],
  mesh: TerrainMeshCache,
  kind: TintOverlayId,
  win?: TileWindow,
  cache: TileHeightCache = tintHeightCache,
  tourismMetrics?: ReadonlyMap<number, TileTourismMetric> | null,
  worldCtx?: WorldContext | null
): OverlayGeometryData {
  const job = tintGeometryJob(tiles, mesh, kind, win, cache, tourismMetrics, worldCtx);
  let r = job.next();
  while (!r.done) r = job.next();
  return r.value;
}

/** Same as buildTintGeometry, but yields after every tile row so the caller can stop at a frame budget. */
export function* tintGeometryJob(
  tiles: Tile[][],
  mesh: TerrainMeshCache,
  kind: TintOverlayId,
  win?: TileWindow,
  cache: TileHeightCache = tintHeightCache,
  tourismMetrics?: ReadonlyMap<number, TileTourismMetric> | null,
  worldCtx?: WorldContext | null
): Generator<void, OverlayGeometryData, void> {
  const b = new Builder();
  const N = MAP_SIZE;
  const wx0 = Math.max(0, win?.x0 ?? 0);
  const wx1 = Math.min(N - 1, win?.x1 ?? N - 1);
  const wy0 = Math.max(0, win?.y0 ?? 0);
  const wy1 = Math.min(N - 1, win?.y1 ?? N - 1);
  if (wx0 > wx1 || wy0 > wy1) return b.finish(); // window entirely off the map (view panned past an edge)
  if (kind === 'resources') {
    // Discrete per-tile tints so distinct deposits (e.g. coal next to stone) stay sharp, including water fish shoals.
    const inset = 0.04;
    for (let ty = wy0; ty <= wy1; ty++) {
      const row = tiles[ty];
      if (!row) continue;
      for (let tx = wx0; tx <= wx1; tx++) {
        const t = row[tx];
        const res = tileResourceTint(t);
        if (!t || !res) continue;
        const onWater = isWaterTile(t) || t.elevation <= 0;
        const x0 = tx + inset;
        const x1 = tx + 1 - inset;
        const z0 = ty + inset;
        const z1 = ty + 1 - inset;
        const rgbLin: RGB = [Math.pow(res.rgb[0], 2.2), Math.pow(res.rgb[1], 2.2), Math.pow(res.rgb[2], 2.2)];
        const hAt = onWater
          ? () => WATER_Y + TERRAIN_LIFT + 0.015
          : (x: number, z: number) => terrainSurfaceHeightAt(mesh, tiles, x, z) + TERRAIN_LIFT + 0.012;
        const i0 = b.vert(x0, hAt(x0, z0), z0, rgbLin, res.alpha);
        const i1 = b.vert(x1, hAt(x1, z0), z0, rgbLin, res.alpha);
        const i2 = b.vert(x1, hAt(x1, z1), z1, rgbLin, res.alpha);
        const i3 = b.vert(x0, hAt(x0, z1), z1, rgbLin, res.alpha);
        b.idx.push(i0, i3, i2, i0, i2, i1);
        b.tiles++;
      }
      yield;
    }
    return b.finish();
  }
  const rentCtx = kind === 'rent' && worldCtx && Array.isArray(worldCtx.civs) ? buildRentContext(worldCtx) : null;
  if (kind === 'tourism' && (!tourismMetrics || tourismMetrics.size === 0)) return b.finish();
  let tourismPeak = 12;
  if (kind === 'tourism' && tourismMetrics) {
    for (const m of tourismMetrics.values()) {
      const sc = tourismMetricScore(m);
      if (sc > tourismPeak) tourismPeak = sc;
    }
  }
  // Only the window plus a one-tile ring is ever read (corner averaging and the height-cache key read neighbours),
  // so both per-tile arrays cover just that box instead of the whole map.
  const rx0 = Math.max(0, wx0 - 1);
  const ry0 = Math.max(0, wy0 - 1);
  const rw = Math.min(N - 1, wx1 + 1) - rx0 + 1;
  const rh = Math.min(N - 1, wy1 + 1) - ry0 + 1;
  const vals = new Float32Array(rw * rh);
  const flags = new Uint8Array(rw * rh); // bit 0: natural tile, bit 1: sand (inputs of the tile surface)
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const gx = rx0 + x;
      const gy = ry0 + y;
      const t = tiles[gy]?.[gx];
      vals[y * rw + x] = tintValue(t, kind, tourismMetrics, tourismPeak, gy * N + gx, rentCtx, worldCtx);
      flags[y * rw + x] = tileFlags(mesh, t);
    }
  }
  // Radial halo splat (r <= 3.0) for Tourism Footfall so vivid halos bloom onto surrounding streets,
  // plazas, and promenades around opaque building footprints (still depth-occluded by buildings).
  if (kind === 'tourism' && tourismMetrics && tourismMetrics.size > 0) {
    const SPLAT_R = 3;
    const SPLAT_FALLOFF_DIV = 3.2;
    const sx0 = Math.max(0, rx0 - SPLAT_R);
    const sy0 = Math.max(0, ry0 - SPLAT_R);
    const sx1 = Math.min(N - 1, rx0 + rw - 1 + SPLAT_R);
    const sy1 = Math.min(N - 1, ry0 + rh - 1 + SPLAT_R);
    for (let sy = sy0; sy <= sy1; sy++) {
      const sRow = tiles[sy];
      if (!sRow) continue;
      for (let sx = sx0; sx <= sx1; sx++) {
        const st = sRow[sx];
        if (!st) continue;
        const srcV = tintValue(st, 'tourism', tourismMetrics, tourismPeak, sy * N + sx);
        if (!(srcV > 0.01)) continue;
        const ny0 = Math.max(ry0, sy - SPLAT_R);
        const ny1 = Math.min(ry0 + rh - 1, sy + SPLAT_R);
        const nx0 = Math.max(rx0, sx - SPLAT_R);
        const nx1 = Math.min(rx0 + rw - 1, sx + SPLAT_R);
        for (let ny = ny0; ny <= ny1; ny++) {
          const dy = ny - sy;
          const nRow = tiles[ny];
          if (!nRow) continue;
          const ly = ny - ry0;
          for (let nx = nx0; nx <= nx1; nx++) {
            const dx = nx - sx;
            const d = Math.hypot(dx, dy);
            if (d > SPLAT_R) continue;
            const nt = nRow[nx];
            if (!nt || nt.terrain === 'deep_water') continue;
            const onWater = isWaterTile(nt) || nt.elevation <= 0;
            if (onWater && nt.structure !== 'quay' && nt.structure !== 'bridge' && nt.structure !== 'ferry_terminal') {
              continue;
            }
            // Smooth cone/quadratic falloff out to r = 3.0 (weight = 0 beyond 3.2)
            const lin = Math.max(0, 1 - d / SPLAT_FALLOFF_DIV);
            const weight = lin * (0.65 + 0.35 * lin);
            const splatV = srcV * weight;
            const lx = nx - rx0;
            const idx = ly * rw + lx;
            const cur = vals[idx];
            if (!(cur === cur) || splatV > cur) {
              vals[idx] = splatV;
            }
          }
        }
      }
    }
  }
  const valAt = (x: number, y: number): number => {
    const lx = x - rx0;
    const ly = y - ry0;
    return lx < 0 || ly < 0 || lx >= rw || ly >= rh ? NaN : vals[ly * rw + lx];
  };
  const flagAt = (x: number, y: number): number => {
    const lx = x - rx0;
    const ly = y - ry0;
    return lx < 0 || ly < 0 || lx >= rw || ly >= rh ? 0 : flags[ly * rw + lx];
  };
  const ramp3 =
    kind === 'landValue'
      ? landValueColor
      : kind === 'tourism'
        ? tourismFootfallColor
        : kind === 'rent'
          ? rentColor
          : kind === 'coverageGaps'
            ? coverageGapColor
            : kind === 'parking'
              ? parkingPressureColor
              : kind === 'telecom'
                ? telecomSignalColor
                : pollutionColor;
  const cornerVal = (cx: number, cy: number, fallback: number): number => {
    let s = 0;
    let n = 0;
    for (let dy = -1; dy <= 0; dy++) {
      for (let dx = -1; dx <= 0; dx++) {
        const v = valAt(cx + dx, cy + dy);
        if (v === v) {
          s += v;
          n++;
        }
      }
    }
    return n ? s / n : fallback;
  };
  const alphaFor = (v: number): number => {
    if (kind === 'pollution') {
      return v < 0.03 ? 0 : 0.24 + 0.48 * Math.min(1, v * 1.4);
    }
    if (kind === 'coverageGaps') {
      return v < 0.1 ? 0 : 0.22 + 0.56 * Math.min(1, v * 1.15);
    }
    if (kind === 'parking') {
      return v <= 0.04 ? 0.06 : 0.10 + 0.38 * Math.pow(Math.min(1, v), 1.15);
    }
    if (kind === 'telecom') {
      return v <= 0.05 ? 0.14 : 0.24 + 0.44 * Math.min(1, v);
    }
    if (kind === 'rent') {
      return 0.22 + 0.48 * Math.min(1, Math.max(0, v) * 1.15);
    }
    if (kind === 'tourism') {
      return v >= 0.25
        ? TINT_ALPHA * (1.28 + 0.34 * Math.min(1, (v - 0.25) / 0.75))
        : TINT_ALPHA * 1.28 * Math.min(1, v / 0.25);
    }
    // Taper alpha around neutral rural land (~0.40) so hills stay natural while low/high districts read sharply.
    const distFromNeutral = Math.abs(v - 0.4);
    return TINT_ALPHA * (0.28 + 0.72 * Math.min(1, distFromNeutral / 0.22));
  };
  const useLinearTint = kind === 'landValue' || kind === 'pollution' || kind === 'rent' || kind === 'coverageGaps' || kind === 'parking' || kind === 'telecom';
  const toTintRgb = (rgb: RGB): RGB =>
    useLinearTint ? [Math.pow(rgb[0], 2.2), Math.pow(rgb[1], 2.2), Math.pow(rgb[2], 2.2)] : rgb;
  const H = cache.heightsArray;
  const ids = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  let tx = 0;
  let ty = 0;
  const push = (u: number, w: number, v: number, y: number): number =>
    b.vert(tx + u, y + TERRAIN_LIFT, ty + w, toTintRgb(ramp3(v)), alphaFor(v));
  for (ty = wy0; ty <= wy1; ty++) {
    for (tx = wx0; tx <= wx1; tx++) {
      const v0 = valAt(tx, ty);
      if (v0 !== v0) continue;
      const c0 = cornerVal(tx, ty, v0);
      const c1 = cornerVal(tx + 1, ty, v0);
      const c2 = cornerVal(tx + 1, ty + 1, v0);
      const c3 = cornerVal(tx, ty + 1, v0);
      if ((kind === 'pollution' || kind === 'tourism') && Math.max(c0, c1, c2, c3) < 0.03) continue;
      if (kind === 'coverageGaps' && Math.max(c0, c1, c2, c3) < 0.12) continue;
      let key = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) key = (key << 2) | flagAt(tx + dx, ty + dy);
      const o = cache.lookup(mesh, tiles, tx, ty, surfaceKey(key, (flagAt(tx, ty) & 1) === 1, tiles, tx, ty));
      // corners of the 3x3 sample grid: (0,0) (1,0) (1,1) (0,1)
      const h0 = H[o];
      const h1 = H[o + 2];
      const h2 = H[o + 8];
      const h3 = H[o + 6];
      const flat = Math.max(h0, h1, h2, h3) - Math.min(h0, h1, h2, h3) < FLAT_EPS;
      if (flat) {
        const i0 = push(0, 0, c0, h0);
        const i1 = push(1, 0, c1, h1);
        const i2 = push(1, 1, c2, h2);
        const i3 = push(0, 1, c3, h3);
        b.idx.push(i0, i3, i2, i0, i2, i1);
      } else {
        for (let j = 0; j < 3; j++) {
          for (let i = 0; i < 3; i++) {
            const u = i / 2;
            const w = j / 2;
            const v = lerp(lerp(c0, c1, u), lerp(c3, c2, u), w);
            ids[j * 3 + i] = push(u, w, v, H[o + j * 3 + i]);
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
  id: OverlayLayerId;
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
  /** Indexed (traffic / gaps) layers: the next due rebuild must happen (new map, lens change, layer just shown). */
  force: boolean;
  /** `OverlayTileIndex.epoch` and the terrain mesh of the geometry on show. */
  epoch: number;
  meshRef: TerrainMeshCache | null;
  /** `mesh.blockStamp` when the geometry on show was built, and the 16x16-tile blocks (plus a 1-block ring) it read terrain from. */
  stamps: Uint32Array | null;
  blocks: Uint8Array | null;
  /** Traffic: per painted road tile, the load (+1000 when striped) the geometry on show was built from. */
  sig: Float64Array | null;
  /** Gaps: the markers of the geometry on show, flattened [nDead, x, y..., nDisc, x, y...]. */
  gapKey: Int32Array | null;
  /** Traffic: the geometry on show and its recolour map (a load-only change rewrites colours in place). */
  data: OverlayGeometryData | null;
  rec: TrafficRecolorMap | null;
  /** Wall-clock second of the last full re-classification backstop. */
  backstopSec: number;
}

/** Tint layers build time-sliced; the others (traffic, gaps) rebuild synchronously. */
function isTintLayer(id: OverlayLayerId): boolean {
  return id === 'landValue' || id === 'pollution' || id === 'tourism' || id === 'rent' || id === 'coverageGaps' || id === 'parking' || id === 'telecom' || id === 'resources';
}

interface TourismSourceLike {
  getChosenCiv?: () => { tourismTileMetrics?: Map<number, TileTourismMetric> } | undefined;
  civs?: ReadonlyArray<{ tourismTileMetrics?: Map<number, TileTourismMetric> }>;
}

function resolveTourismMetrics(
  source: OverlayDirtySource | undefined,
  explicit: ReadonlyMap<number, TileTourismMetric> | null
): ReadonlyMap<number, TileTourismMetric> | null {
  if (explicit) return explicit;
  if (!source) return null;
  const s = source as unknown as TourismSourceLike;
  const civs = s.civs;
  if (civs && civs.length > 0) {
    let single: Map<number, TileTourismMetric> | null = null;
    let merged: Map<number, TileTourismMetric> | null = null;
    for (let i = 0; i < civs.length; i++) {
      const m = civs[i]?.tourismTileMetrics;
      if (!(m instanceof Map) || m.size === 0) continue;
      if (!single) {
        single = m;
      } else {
        if (!merged) merged = new Map(single);
        for (const [k, v] of m) {
          const prev = merged.get(k);
          if (!prev || tourismMetricScore(v) > tourismMetricScore(prev)) merged.set(k, v);
        }
      }
    }
    if (merged) return merged;
    if (single) return single;
  }
  const chosenMetrics = s.getChosenCiv?.()?.tourismTileMetrics;
  return chosenMetrics instanceof Map ? chosenMetrics : null;
}

/** True when the height field changed in any block the layer's geometry read terrain from since it was built. */
function terrainMoved(layer: Layer, mesh: TerrainMeshCache): boolean {
  const stamps = layer.stamps;
  const blocks = layer.blocks;
  if (!stamps || !blocks) return true;
  const now = mesh.blockStamp;
  for (let b = 0; b < now.length; b++) if (blocks[b] !== 0 && now[b] !== stamps[b]) return true;
  return false;
}

/**
 * Blocks (GEO_BLOCKS x GEO_BLOCKS, 16x16 tiles each) holding road / travel tiles - and, for Gaps, its markers - plus
 * the ring of blocks around them. Road heights read the terrain under the tile and (bridges, ramps, overpasses) at
 * the other end of a span, which is itself a road tile or its neighbour.
 */
function blocksNear(ix: OverlayTileIndex, withMarkers: boolean): Uint8Array {
  const out = new Uint8Array(GEO_BLOCKS * GEO_BLOCKS);
  const mark = (p: number): void => {
    const by = Math.floor(p / MAP_SIZE) >> GEO_BLOCK_SHIFT;
    const bx = (p % MAP_SIZE) >> GEO_BLOCK_SHIFT;
    for (let y = Math.max(0, by - 1); y <= Math.min(GEO_BLOCKS - 1, by + 1); y++) {
      for (let x = Math.max(0, bx - 1); x <= Math.min(GEO_BLOCKS - 1, bx + 1); x++) out[y * GEO_BLOCKS + x] = 1;
    }
  };
  const roads = ix.roads;
  for (let k = 0; k < roads.length; k++) mark(roads[k]);
  const travel = ix.travel;
  for (let k = 0; k < travel.length; k++) mark(travel[k]);
  const interest = ix.interest;
  if (withMarkers && interest) for (let p = 0; p < interest.length; p++) if (interest[p] !== 0) mark(p);
  return out;
}

function gapKeyOf(g: NetworkGaps): Int32Array {
  const out = new Int32Array(2 + 2 * (g.deadEnds.length + g.disconnected.length));
  let i = 0;
  out[i++] = g.deadEnds.length;
  for (const d of g.deadEnds) {
    out[i++] = d.x;
    out[i++] = d.y;
  }
  out[i++] = g.disconnected.length;
  for (const d of g.disconnected) {
    out[i++] = d.x;
    out[i++] = d.y;
  }
  return out;
}

/** 0: identical, 1: only loads of tiles that stay painted and keep their stripe changed, 2: anything else. */
function compareTrafficSig(a: Float64Array, b: Float64Array): 0 | 1 | 2 {
  if (a.length !== b.length) return 2;
  let loadOnly = false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (x === y) continue;
    if (x < 0 || y < 0 || x >= 1000 !== y >= 1000) return 2;
    loadOnly = true;
  }
  return loadOnly ? 1 : 0;
}

function sameArray(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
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
  /** Cached road / travel / building tile lists for the Traffic and Gaps layers (used when update() gets a dirty source). */
  public readonly index = new OverlayTileIndex();
  /** Indexed Traffic / Gaps layers: due rebuilds that rebuilt geometry, recoloured it in place, or were skipped (tests, tools). */
  public readonly stats = { rebuilds: 0, recolors: 0, skips: 0 };
  private lens: LensData | null = null;
  private explicitTourismMetrics: ReadonlyMap<number, TileTourismMetric> | null = null;
  // Cheap change-detection fields for the lens (same equivalence as lensKey, without building a string every frame)
  private lensPurpose = 'all';
  private lensPeak = false;
  private lensPhase = '';

  /** Optional explicit per-tile tourism metrics map (tests/tools); in-game `update(..., state)` reads `civ.tourismTileMetrics` directly. */
  public setTourismMetrics(metrics: ReadonlyMap<number, TileTourismMetric> | null): void {
    if (this.explicitTourismMetrics === metrics) return;
    this.explicitTourismMetrics = metrics;
    const layer = this.layers.find((l) => l.id === 'tourism');
    if (layer) {
      layer.lastBuildSec = -1e9;
      layer.lastVersion = -1;
    }
  }

  /**
   * Show the traffic heatmap for one trip purpose (or all traffic: null). The volumes array is reused in place by the
   * solver, so only a change of purpose, peak mode or phase forces a rebuild; fresh numbers arrive with the usual refresh.
   */
  public setTrafficLens(lens: LensData | null): void {
    this.lens = lens;
    let purpose = 'all';
    let peak = false;
    let phase = '';
    if (lens && !isAllTraffic(lens.lens)) {
      purpose = lens.lens.purpose;
      peak = lens.lens.atPeak;
      phase = peak ? '' : lens.phase; // at-peak ignores the current phase
    }
    if (purpose === this.lensPurpose && peak === this.lensPeak && phase === this.lensPhase) return;
    this.lensPurpose = purpose;
    this.lensPeak = peak;
    this.lensPhase = phase;
    const layer = this.layers.find((l) => l.id === 'traffic');
    if (layer) {
      layer.lastBuildSec = -1e9;
      layer.lastVersion = -1;
      layer.force = true;
    }
  }

  constructor(scene: THREE.Scene) {
    this.group.name = 'data-overlays-3d';
    for (const id of ['landValue', 'pollution', 'tourism', 'rent', 'coverageGaps', 'parking', 'telecom', 'resources', 'traffic', 'network_gaps'] as OverlayLayerId[]) {
      const mat = makeMaterial();
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
      mesh.name = `overlay-${id}`;
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = id === 'traffic' || id === 'network_gaps' ? 20 : 10;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this.group.add(mesh);
      this.layers.push({ id, mesh, mat, lastBuildSec: -1e9, lastVersion: -1, lastTiles: null, wasOn: false, cx: -1e9, cz: -1e9, job: null, hasGeo: false, force: true, epoch: -1, meshRef: null, stamps: null, blocks: null, sig: null, gapKey: null, data: null, rec: null, backstopSec: -1e9 });
    }
    this.updateOrder = [...this.layers].sort((a, b) => Number(!isTintLayer(b.id)) - Number(!isTintLayer(a.id)));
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

  /**
   * Call once per frame before rendering. `nowSec` is wall-clock seconds.
   * `source` (pass the WorldState) lets the Traffic and Gaps layers follow the dirty-tile stream: they then walk cached
   * road / building lists and rebuild only when their inputs changed. Call this BEFORE the renderer's frame (which
   * trims the stream). Without it they re-scan the whole map at every due rebuild, as before.
   */
  public update(
    tiles: Tile[][],
    mesh: TerrainMeshCache,
    renderVersion: number,
    flags: DataOverlayFlags,
    nowSec: number,
    dtSec: number,
    centreX = MAP_SIZE / 2,
    centreZ = MAP_SIZE / 2,
    source?: OverlayDirtySource
  ): void {
    // Fade on our own wall clock (rAF dt can be negative/clamped on slow frames): ~120 ms to full.
    const dt = this.lastNowSec < 0 ? 1 : Math.max(0, Math.min(0.5, nowSec - this.lastNowSec));
    this.lastNowSec = nowSec;
    void dtSec;
    let buildMs = 0;
    let built = false;
    const deadline = performance.now() + this.tintSliceMs; // shared by all tint layers this frame
    let tintProgressed = false; // one row per frame is guaranteed overall (not per layer), so jobs always finish
    // With a dirty source the Traffic / Gaps layers walk cached tile lists and skip rebuilds that cannot change
    // anything. The index must follow the dirty stream every frame it is in use (the renderer trims it after this).
    const useIndex = source !== undefined && (flags.traffic || flags.network_gaps === true);
    if (useIndex) this.index.sync(tiles, source!);
    else this.index.markStale();
    // Traffic first: its synchronous rebuild then counts against the frame budget the tints share.
    for (const layer of this.updateOrder) {
      const on = Boolean(flags[layer.id]);
      // A new map (new game / load) while the tint is on: the old map's tint must fade out while the new one builds.
      if (on && isTintLayer(layer.id) && layer.lastTiles !== null && layer.lastTiles !== tiles) layer.hasGeo = false;
      const target = on && layer.hasGeo ? 1 : 0;
      const fade = Math.max(0, Math.min(1, layer.mat.opacity + (target - layer.mat.opacity) * Math.min(1, dt * 9)));
      layer.mat.opacity = Math.abs(fade - target) < 0.01 ? target : fade;
      layer.mesh.visible = layer.mat.opacity > 0.01;
      if (!on) {
        layer.wasOn = false;
        layer.job = null;
        // Its geometry is now out of date: on re-enable, fade in only once a fresh build lands (traffic rebuilds
        // synchronously, so it is back the same frame).
        layer.hasGeo = false;
        continue;
      }
      const tint = isTintLayer(layer.id);
      const since = nowSec - layer.lastBuildSec;
      const stale =
        !layer.wasOn ||
        layer.lastTiles !== tiles ||
        (layer.lastVersion !== renderVersion && since >= (tint ? TINT_VERSION_MIN_SEC : OVERLAY_VERSION_MIN_SEC)) ||
        (tint && Math.hypot(centreX - layer.cx, centreZ - layer.cz) > TINT_RECENTRE) ||
        since >= (tint ? TINT_REFRESH_SEC : OVERLAY_REFRESH_SEC);
      // A running tint job is only abandoned when its input itself is gone (layer re-enabled, new map). For a moved
      // view, a sim tick or the periodic refresh it finishes first, and the next frame starts the follow-up from
      // the newest centre: restarting on every recentre starved the tint while panning (a job takes ~20 frames;
      // panning over TINT_RECENTRE tiles in that time threw it away before it ever completed).
      const mustRestart = !layer.wasOn || layer.lastTiles !== tiles;
      if (stale && !tint && (mustRestart || layer.meshRef !== mesh)) layer.force = true;
      if (stale && (!layer.job || mustRestart)) {
        // Stamp the request now so a build in progress is not restarted every frame.
        layer.lastBuildSec = nowSec;
        layer.lastVersion = renderVersion;
        layer.lastTiles = tiles;
        layer.cx = centreX;
        layer.cz = centreZ;
        layer.wasOn = true;
        if (tint) {
          const tourismMetrics =
            layer.id === 'tourism' ? resolveTourismMetrics(source, this.explicitTourismMetrics) : null;
          const worldCtx =
            (layer.id === 'rent' || layer.id === 'coverageGaps' || layer.id === 'parking' || layer.id === 'telecom') && source && Array.isArray((source as unknown as WorldContext).civs)
              ? (source as unknown as WorldContext)
              : null;
          layer.job = tintGeometryJob(
            tiles,
            mesh,
            layer.id as TintOverlayId,
            {
              x0: Math.floor(centreX - TINT_RADIUS),
              x1: Math.ceil(centreX + TINT_RADIUS),
              y0: Math.floor(centreZ - TINT_RADIUS),
              y1: Math.ceil(centreZ + TINT_RADIUS),
            },
            tintHeightCache,
            tourismMetrics,
            worldCtx
          );
        } else {
          const t0 = performance.now();
          let rebuilt = true;
          if (useIndex) {
            rebuilt = this.buildIndexed(layer, tiles, mesh, nowSec);
          } else {
            this.apply(layer, layer.id === 'network_gaps' ? buildNetworkGapsGeometry(tiles, mesh) : buildTrafficGeometry(tiles, mesh, this.lens));
          }
          if (rebuilt) {
            buildMs += performance.now() - t0;
            built = true;
            tintProgressed = true; // this frame already paid for traffic: tints only use what budget is left
          }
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

  /**
   * Indexed rebuild of a Traffic / Gaps layer that is due. Rebuilds the geometry only when something that feeds it
   * changed: the layer was forced (new map, lens, just shown, backstop), the index saw a tile change near the
   * network (`epoch`), the terrain moved (`geoVersion`), or - the one input nothing signals - a painted road's load
   * (Traffic) or the set of gap markers (Gaps) differs from what is on show. Returns true when it rebuilt.
   */
  private buildIndexed(layer: Layer, tiles: Tile[][], mesh: TerrainMeshCache, nowSec: number): boolean {
    const ix = this.index;
    if (nowSec - layer.backstopSec >= OVERLAY_BACKSTOP_SEC) {
      layer.backstopSec = nowSec;
      ix.rescan(tiles, true); // bumps the epoch (and so rebuilds) only if a class or a road's fingerprint differs
    }
    const moved = layer.force || layer.epoch !== ix.epoch || layer.meshRef !== mesh || terrainMoved(layer, mesh);
    if (layer.id === 'network_gaps') {
      const gaps = findNetworkGapsIndexed(tiles, ix);
      const key = gapKeyOf(gaps);
      if (!moved && layer.gapKey !== null && sameArray(layer.gapKey, key)) {
        this.stats.skips++;
        return false;
      }
      this.apply(layer, buildGapsGeometryFrom(tiles, mesh, gaps));
      layer.gapKey = key;
      this.markGapInterest(tiles, gaps);
    } else {
      const list = ix.roads;
      const sig = this.trafficSignature(tiles, list);
      if (!moved && layer.sig !== null) {
        const diff = compareTrafficSig(layer.sig, sig);
        if (diff === 0) {
          this.stats.skips++;
          return false;
        }
        if (diff === 1 && layer.data && layer.rec && recolorTrafficGeometry(tiles, this.lens, layer.data, layer.rec)) {
          // Only loads moved: keep positions and indices, upload just the colours.
          const attr = layer.mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
          attr.needsUpdate = true;
          layer.sig = sig;
          this.stats.recolors++;
          return true;
        }
      }
      const out: { map: TrafficRecolorMap | null } = { map: null };
      const data = buildTrafficGeometryFromList(tiles, mesh, this.lens, list, out);
      this.apply(layer, data);
      layer.data = data;
      layer.rec = out.map;
      layer.sig = sig;
    }
    this.stats.rebuilds++;
    layer.force = false;
    layer.epoch = ix.epoch;
    layer.meshRef = mesh;
    layer.stamps = mesh.blockStamp.slice();
    layer.blocks = blocksNear(ix, layer.id === 'network_gaps');
    return true;
  }

  /** What the traffic geometry reads that no dirty mark announces: each painted road's load and its transit stripe. */
  private trafficSignature(tiles: Tile[][], list: Int32Array): Float64Array {
    const prepared = prepareLens(this.lens);
    const out = new Float64Array(list.length);
    for (let k = 0; k < list.length; k++) {
      const p = list[k];
      const t = tiles[Math.floor(p / MAP_SIZE)]?.[p % MAP_SIZE];
      let v = -1; // no load: not painted
      if (t && t.trafficLoad !== undefined) {
        v = prepared ? lensLoadFast(prepared, t, p) : t.trafficLoad;
        if (needsTransit(t)) v += 1000;
      }
      out[k] = v;
    }
    return out;
  }

  /** Tiles whose surroundings the Gaps markers depend on, so a nearby tile change reaches the layer's epoch check. */
  private markGapInterest(tiles: Tile[][], gaps: NetworkGaps): void {
    const interest = (this.index.interest ??= new Uint8Array(MAP_SIZE * MAP_SIZE));
    interest.fill(0);
    for (const d of gaps.deadEnds) interest[d.y * MAP_SIZE + d.x] = 1;
    for (const d of gaps.disconnected) {
      const t = tiles[d.y][d.x];
      const size = t.multiTileOrigin ? getMultiTileSize(t) : { w: 1, h: 1 };
      for (let dy = 0; dy < size.h; dy++) {
        for (let dx = 0; dx < size.w; dx++) {
          if (d.x + dx < MAP_SIZE && d.y + dy < MAP_SIZE) interest[(d.y + dy) * MAP_SIZE + d.x + dx] = 1;
        }
      }
    }
  }

  /** Vertex count of an overlay's current mesh (debug / tests). */
  public triangleCount(id: OverlayLayerId): number {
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
