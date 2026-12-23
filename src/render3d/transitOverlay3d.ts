/**
 * AD9 3D transit-line overlay: every line drawn as a ribbon in its own colour (dynamic/transitService.ts
 * `transitLineColor`, the same colour as its vehicles' livery and its UI swatch), riding the track / viaduct / road
 * it runs on, with a white roundel at each terminus and stop. Metro lines show at street level as a dashed ribbon.
 *
 * Like overlays3d.ts it is one transparent, depth-tested, non-writing mesh outside the chunk pipeline (1 draw call),
 * rebuilt only while shown and only when the lines change (or, throttled, when the map changes).
 */
import * as THREE from 'three';
import {
  type AerialTransitLine,
  type CurveTileGeom,
  MAP_SIZE,
  type Tile,
  type TransitLine,
  type TransitMode,
  getElRailCurveGeom,
  getRailCurveGeom,
  getSubwayCurveGeom,
} from '../types.ts';
import type { WorldState } from '../sim/engine.ts';
import type { TerrainMeshCache } from '../render/terrainMesh.ts';
import { sampleAerialCatenary } from '../sim/aerialTransit.ts';
import { groundHeightAt } from './coords3d.ts';
import { terrainSurfaceHeightAt } from './terrainField.ts';
import { sampleWorldHeight } from './dynamic/paths.ts';
import { isRailMode, planLineRoute, railUnderDeckTiles, transitLineColor } from './dynamic/transitService.ts';
import type { LayerHint } from './dynamic/types.ts';

export const TRANSIT_OVERLAY_LIFT = 0.075;
export const TRANSIT_OVERLAY_WIDTH = 0.13;
export const TRANSIT_OVERLAY_REBUILD_MIN_SEC = 1.0;

export interface TransitOverlayData {
  positions: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
  lineCount: number;
  stopCount: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Legend ramp for the toolbar swatch: the per-mode default colours side by side. */
export function transitLegendColor(v: number): [number, number, number] {
  const stops = ['#a83a2f', '#7c5cc4', '#e6b333', '#1d6fb8', '#e11d48', '#38bdf8'];
  return hexToRgb(stops[Math.min(stops.length - 1, Math.floor(v * stops.length))]);
}

/** Signature of everything the overlay depends on in the lines themselves. */
export function transitOverlaySignature(lines: readonly TransitLine[]): string {
  let sig = `${lines.length}`;
  for (const l of lines) sig += `|${l.id}:${l.color ?? ''}:${l.path?.length ?? 0}:${l.stops?.length ?? 0}:${l.path?.[0]?.x ?? -1}`;
  return sig;
}

/**
 * Allocation-free numeric hash of everything the overlay depends on in the lines (id, colour, path, stop tiles).
 * Fallback key for worlds without `transitLinesVersion`; the string signature above is kept for tests and tooling.
 */
export function transitOverlayHash(lines: readonly TransitLine[]): number {
  let h = lines.length | 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const id = l.id;
    for (let k = 0; k < id.length; k++) h = (Math.imul(h, 31) + id.charCodeAt(k)) | 0;
    const c = l.color;
    if (c) for (let k = 0; k < c.length; k++) h = (Math.imul(h, 31) + c.charCodeAt(k)) | 0;
    const path = l.path;
    if (path) {
      h = (Math.imul(h, 31) + path.length) | 0;
      if (path.length > 0) {
        h = (Math.imul(h, 31) + path[0].x * 1031 + path[0].y) | 0;
        const e = path[path.length - 1];
        h = (Math.imul(h, 31) + e.x * 1031 + e.y) | 0;
      }
    }
    const stops = l.stops;
    if (stops) {
      h = (Math.imul(h, 31) + stops.length) | 0;
      for (let k = 0; k < stops.length; k++) h = (Math.imul(h, 31) + stops[k].x * 1031 + stops[k].y) | 0;
    }
  }
  return h;
}

function resolveTransitTileCurveGeom(
  mode: TransitMode,
  tiles: Tile[][],
  tx: number,
  ty: number,
  under?: Set<number>
): CurveTileGeom | undefined {
  const t = tiles[ty]?.[tx];
  if (!t) return undefined;
  if (mode === 'metro') return getSubwayCurveGeom(t);
  if (mode === 'el_rail' || mode === 'hsr') {
    if (under?.has(ty * MAP_SIZE + tx)) return getRailCurveGeom(t);
    return getElRailCurveGeom(t) ?? getRailCurveGeom(t);
  }
  if (mode === 'rail' || mode === 'freight_rail') {
    if (!under?.has(ty * MAP_SIZE + tx)) {
      const elCg = getElRailCurveGeom(t);
      if (elCg) return elCg;
    }
    return getRailCurveGeom(t);
  }
  if (mode === 'bus' || mode === 'tour_bus' || mode === 'tram') return t.curveGeom;
  return undefined;
}

/**
 * Expands a transit line's tile path into world XZ samples, subdividing curved subway (`getSubwayCurveGeom`),
 * curved viaduct (`getElRailCurveGeom`), curved rail, and curved road tiles along their Bezier arcs.
 */
export function expandTransitOverlayPoints(
  mode: TransitMode,
  tiles: Tile[][],
  pts: ReadonlyArray<{ x: number; y: number }>,
  under?: Set<number>
): { points: Array<[number, number]>; hasCurves: boolean } {
  let hasCurves = false;
  for (let k = 0; k < pts.length; k++) {
    if (resolveTransitTileCurveGeom(mode, tiles, pts[k].x, pts[k].y, under)) {
      hasCurves = true;
      break;
    }
  }

  const P: Array<[number, number]> = [];
  if (!hasCurves) {
    // Densify: two samples per tile step so the ribbon follows ramps and viaduct ends
    for (let k = 0; k < pts.length; k++) {
      const x = pts[k].x + 0.5;
      const z = pts[k].y + 0.5;
      if (k > 0) {
        const px = pts[k - 1].x + 0.5;
        const pz = pts[k - 1].y + 0.5;
        P.push([(px + x) * 0.5, (pz + z) * 0.5]);
      }
      P.push([x, z]);
    }
    return { points: P, hasCurves: false };
  }

  const pushDedup = (wx: number, wz: number): void => {
    const last = P[P.length - 1];
    if (last && Math.hypot(wx - last[0], wz - last[1]) < 1e-4) return;
    P.push([wx, wz]);
  };
  const pushWithMid = (wx: number, wz: number): void => {
    const last = P[P.length - 1];
    if (last) {
      const dist = Math.hypot(wx - last[0], wz - last[1]);
      if (dist >= 0.35) pushDedup((last[0] + wx) * 0.5, (last[1] + wz) * 0.5);
    }
    pushDedup(wx, wz);
  };

  const curveSteps = 6;
  for (let k = 0; k < pts.length; k++) {
    const curr = pts[k];
    const cg = resolveTransitTileCurveGeom(mode, tiles, curr.x, curr.y, under);
    if (!cg) {
      pushWithMid(curr.x + 0.5, curr.y + 0.5);
      continue;
    }
    const inWX = curr.x + cg.inPt[0];
    const inWZ = curr.y + cg.inPt[1];
    const outWX = curr.x + cg.outPt[0];
    const outWZ = curr.y + cg.outPt[1];
    let forward = true;
    if (P.length > 0) {
      const prev = P[P.length - 1];
      forward = Math.hypot(prev[0] - inWX, prev[1] - inWZ) <= Math.hypot(prev[0] - outWX, prev[1] - outWZ);
    } else if (k + 1 < pts.length) {
      const next = pts[k + 1];
      const nextCg = resolveTransitTileCurveGeom(mode, tiles, next.x, next.y, under);
      let nx = next.x + 0.5;
      let nz = next.y + 0.5;
      if (nextCg) {
        const nInX = next.x + nextCg.inPt[0];
        const nInZ = next.y + nextCg.inPt[1];
        const nOutX = next.x + nextCg.outPt[0];
        const nOutZ = next.y + nextCg.outPt[1];
        const dToNIn = Math.min(Math.hypot(inWX - nInX, inWZ - nInZ), Math.hypot(outWX - nInX, outWZ - nInZ));
        const dToNOut = Math.min(Math.hypot(inWX - nOutX, inWZ - nOutZ), Math.hypot(outWX - nOutX, outWZ - nOutZ));
        nx = dToNIn <= dToNOut ? nInX : nOutX;
        nz = dToNIn <= dToNOut ? nInZ : nOutZ;
      }
      forward = Math.hypot(nx - outWX, nz - outWZ) <= Math.hypot(nx - inWX, nz - inWZ);
    }
    const firstWX = forward ? inWX : outWX;
    const firstWZ = forward ? inWZ : outWZ;
    pushWithMid(firstWX, firstWZ);
    for (let s = 1; s <= curveSteps; s++) {
      const u = forward ? s / curveSteps : 1 - s / curveSteps;
      const mu = 1 - u;
      const wx = curr.x + mu * mu * cg.inPt[0] + 2 * mu * u * cg.ctrlPt[0] + u * u * cg.outPt[0];
      const wz = curr.y + mu * mu * cg.inPt[1] + 2 * mu * u * cg.ctrlPt[1] + u * u * cg.outPt[1];
      pushDedup(wx, wz);
    }
  }
  return { points: P, hasCurves: true };
}

/** Builds the overlay geometry for all lines of `state` (pure apart from height sampling). */
export function buildTransitOverlayGeometry(
  lines: readonly TransitLine[],
  tiles: Tile[][],
  mesh: TerrainMeshCache,
  aerialLines?: readonly AerialTransitLine[]
): TransitOverlayData {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const hs = { y: 0, hidden: false };
  let lineCount = 0;
  let stopCount = 0;

  const heightAt = (x: number, z: number, layer: LayerHint | 'ground'): number => {
    if (layer === 'ground') return terrainSurfaceHeightAt(mesh, tiles, x, z);
    sampleWorldHeight(mesh, tiles, x, z, layer, hs);
    return hs.y;
  };

  const vert = (x: number, y: number, z: number, c: [number, number, number], a: number): number => {
    pos.push(x, y, z);
    col.push(c[0], c[1], c[2], a);
    return pos.length / 3 - 1;
  };

  const disc = (x: number, y: number, z: number, r: number, c: [number, number, number], a: number): void => {
    const centre = vert(x, y, z, c, a);
    const seg = 10;
    const first = pos.length / 3;
    for (let i = 0; i < seg; i++) {
      const th = (i / seg) * Math.PI * 2;
      vert(x + Math.cos(th) * r, y, z + Math.sin(th) * r, c, a);
    }
    for (let i = 0; i < seg; i++) idx.push(centre, first + ((i + 1) % seg), first + i);
  };

  lines.forEach((line, li) => {
    let pts: Array<{ x: number; y: number }>;
    let stopTiles: Array<{ x: number; y: number }>;
    if (line.mode === 'ferry' || line.mode === 'metro') {
      if (!line.path || line.path.length < 2) return;
      pts = line.path;
      stopTiles = [pts[0], ...(line.stops ?? []), pts[pts.length - 1]];
    } else {
      const route = planLineRoute(line, tiles);
      if (!route) return;
      pts = route.pts;
      stopTiles = [pts[0], ...route.stopIdx.map((k) => route.pts[k]), pts[pts.length - 1]];
    }
    const layer: LayerHint | 'ground' =
      line.mode === 'ferry' ? 'water' : line.mode === 'metro' ? 'ground' : isRailMode(line.mode) ? 'rail' : 'surface';
    // Where a rail line runs under a viaduct its ribbon stays on the ground with it
    const under = railUnderDeckTiles(line.mode, tiles, pts);
    const layerAt = (x: number, z: number): LayerHint | 'ground' =>
      under?.has(Math.floor(z) * MAP_SIZE + Math.floor(x)) ? 'surface' : layer;
    const c = hexToRgb(transitLineColor(line));
    // Lines sharing a corridor sit side by side instead of on top of each other
    const lane = ((li % 3) - 1) * (TRANSIT_OVERLAY_WIDTH * 0.95);
    const dashed = line.mode === 'metro';

    const { points: P, hasCurves } = expandTransitOverlayPoints(line.mode, tiles, pts, under);
    const n = P.length;
    if (n < 2) return;
    lineCount++;
    let prevL = -1;
    let prevR = -1;
    let cumArc = 0;
    for (let k = 0; k < n; k++) {
      let segLen = 0;
      if (k > 0) {
        segLen = Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]);
      }
      const a = P[Math.max(0, k - 1)];
      const b = P[Math.min(n - 1, k + 1)];
      let dx = b[0] - a[0];
      let dz = b[1] - a[1];
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      const nx = -dz;
      const nz = dx;
      const cx = P[k][0] + nx * lane;
      const cz = P[k][1] + nz * lane;
      const hw = TRANSIT_OVERLAY_WIDTH * 0.5;
      const baseRibbonY =
        layer === 'ground'
          ? Math.max(
              heightAt(cx, cz, layer),
              heightAt(cx + nx * hw, cz + nz * hw, layer),
              heightAt(cx - nx * hw, cz - nz * hw, layer)
            )
          : heightAt(cx, cz, layerAt(cx, cz));
      const y = baseRibbonY + TRANSIT_OVERLAY_LIFT;
      const alpha = 0.9;
      const L = vert(cx + nx * hw, y, cz + nz * hw, c, alpha);
      const R = vert(cx - nx * hw, y, cz - nz * hw, c, alpha);
      const midArc = cumArc + segLen * 0.5;
      cumArc += segLen;
      const drawSeg = !dashed || (hasCurves ? (Math.floor(midArc / 0.48) & 1) === 0 : (k & 1) === 1);
      if (prevL >= 0 && drawSeg) idx.push(prevR, prevL, L, prevR, L, R);
      prevL = L;
      prevR = R;
    }
    const white: [number, number, number] = [0.97, 0.98, 0.99];
    const tourGoldHalo: [number, number, number] = hexToRgb('#f4c430');
    for (const st of stopTiles) {
      const stCg = resolveTransitTileCurveGeom(line.mode, tiles, st.x, st.y, under);
      const x = stCg ? st.x + 0.25 * stCg.inPt[0] + 0.5 * stCg.ctrlPt[0] + 0.25 * stCg.outPt[0] : st.x + 0.5;
      const z = stCg ? st.y + 0.25 * stCg.inPt[1] + 0.5 * stCg.ctrlPt[1] + 0.25 * stCg.outPt[1] : st.y + 0.5;
      let baseStopY = heightAt(x, z, layerAt(x, z));
      if (layer === 'ground') {
        baseStopY = Math.max(
          baseStopY,
          heightAt(x + 0.17, z, layer),
          heightAt(x - 0.17, z, layer),
          heightAt(x, z + 0.17, layer),
          heightAt(x, z - 0.17, layer)
        );
      }
      const y = baseStopY + TRANSIT_OVERLAY_LIFT + 0.004;
      disc(x, y, z, 0.17, [0.06, 0.09, 0.16], 0.92);
      if (line.mode === 'tour_bus') {
        disc(x, y + 0.001, z, 0.15, tourGoldHalo, 0.96);
      }
      disc(x, y + 0.002, z, 0.13, white, 0.96);
      disc(x, y + 0.004, z, 0.075, c, 1);
      stopCount++;
    }
  });

  if (aerialLines && aerialLines.length > 0) {
    const sampler = (wx: number, wz: number): number => groundHeightAt(mesh, tiles, wx, wz);
    const white: [number, number, number] = [0.97, 0.98, 0.99];
    for (const al of aerialLines) {
      const c = hexToRgb(al.color || (al.kind === 'funicular' ? '#f59e0b' : al.kind === 'cable_car' ? '#ec4899' : '#f43f5e'));
      const steps = 16;
      const hw = TRANSIT_OVERLAY_WIDTH * 0.45;
      let prevL = -1;
      let prevR = -1;
      lineCount++;
      for (let k = 0; k <= steps; k++) {
        const pt = sampleAerialCatenary(tiles, al, k / steps, 0, sampler);
        const l = Math.hypot(pt.tx, pt.tz) || 1;
        const nx = -pt.tz / l;
        const nz = pt.tx / l;
        const ry = pt.y + 0.06;
        const L = vert(pt.x + nx * hw, ry, pt.z + nz * hw, c, 0.92);
        const R = vert(pt.x - nx * hw, ry, pt.z - nz * hw, c, 0.92);
        if (prevL >= 0) idx.push(prevR, prevL, L, prevR, L, R);
        prevL = L;
        prevR = R;
      }
      for (const sEnd of [0, 1]) {
        const pt = sampleAerialCatenary(tiles, al, sEnd, 0, sampler);
        const ry = pt.y + 0.065;
        disc(pt.x, ry, pt.z, 0.16, [0.06, 0.09, 0.16], 0.92);
        disc(pt.x, ry + 0.002, pt.z, 0.12, white, 0.96);
        disc(pt.x, ry + 0.004, pt.z, 0.07, c, 1);
        stopCount++;
      }
    }
  }

  return {
    positions: new Float32Array(pos),
    colors: new Float32Array(col),
    indices: new Uint32Array(idx),
    lineCount,
    stopCount,
  };
}

export class TransitLineOverlay3D {
  public readonly mesh: THREE.Mesh;
  private readonly mat: THREE.MeshBasicMaterial;
  private lastSig = 0;
  private lastLinesVersion = -1;
  private lastVersion = -1;
  private lastBuildSec = -1e9;
  private lastTiles: unknown = null;
  private lastNowSec = -1;
  private hasGeo = false;

  constructor(scene: THREE.Scene) {
    this.mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.mat);
    this.mesh.name = 'overlay-transit-lines';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 22;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    scene.add(this.mesh);
  }

  public update(state: WorldState, terrain: TerrainMeshCache, on: boolean, nowSec: number): void {
    const dt = this.lastNowSec < 0 ? 1 : Math.max(0, Math.min(0.5, nowSec - this.lastNowSec));
    this.lastNowSec = nowSec;
    if (on) {
      // transitLinesVersion + aerialLinesVersion are bumped on line edits; without them, fall back to a numeric hash.
      const linesVersion = (state as { transitLinesVersion?: number }).transitLinesVersion;
      const aerialVersion = (state as { aerialLinesVersion?: number }).aerialLinesVersion ?? 0;
      const sig = linesVersion === undefined ? transitOverlayHash(state.transitLines) : 0;
      const combinedVer = linesVersion === undefined ? 0 : (((linesVersion | 0) * 1000003) ^ (aerialVersion | 0)) | 0;
      const linesChanged = linesVersion === undefined ? sig !== this.lastSig : combinedVer !== this.lastLinesVersion;
      const stale =
        !this.hasGeo ||
        linesChanged ||
        this.lastTiles !== state.tiles ||
        (state.renderDirtyVersion !== this.lastVersion && nowSec - this.lastBuildSec >= TRANSIT_OVERLAY_REBUILD_MIN_SEC);
      if (stale) {
        const data = buildTransitOverlayGeometry(state.transitLines, state.tiles, terrain, state.aerialLines);
        this.mesh.geometry.dispose();
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
        g.setAttribute('color', new THREE.BufferAttribute(data.colors, 4));
        g.setIndex(new THREE.BufferAttribute(data.indices, 1));
        this.mesh.geometry = g;
        this.lastSig = sig;
        this.lastLinesVersion = combinedVer;
        this.lastVersion = state.renderDirtyVersion;
        this.lastBuildSec = nowSec;
        this.lastTiles = state.tiles;
        this.hasGeo = true;
      }
    } else {
      this.hasGeo = false;
    }
    const target = on && this.hasGeo ? 1 : 0;
    const o = this.mat.opacity + (target - this.mat.opacity) * Math.min(1, dt * 9);
    this.mat.opacity = Math.abs(o - target) < 0.01 ? target : o;
    this.mesh.visible = this.mat.opacity > 0.01;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
    this.mesh.removeFromParent();
  }
}
