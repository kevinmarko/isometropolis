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
  type Coord,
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
import { WATER_Y, groundHeightAt } from './coords3d.ts';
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

function srgbToLin(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function hexToRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [srgbToLin(((n >> 16) & 255) / 255), srgbToLin(((n >> 8) & 255) / 255), srgbToLin((n & 255) / 255)];
}

/** Legend ramp for the toolbar swatch: the per-mode default colours side by side (CSS sRGB 0..1). */
export function transitLegendColor(v: number): [number, number, number] {
  const stops = ['#a83a2f', '#7c5cc4', '#e6b333', '#1d6fb8', '#e11d48', '#38bdf8'];
  const hex = stops[Math.min(stops.length - 1, Math.floor(v * stops.length))];
  const n = Number.parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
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
      if (line.mode === 'ferry') {
        baseStopY = Math.max(baseStopY, WATER_Y, terrainSurfaceHeightAt(mesh, tiles, x, z));
      } else if (layer === 'ground') {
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

/**
 * Structural overlay payload for the interactive transit line builder / editor preview.
 * Mirrors `LineBuilderOverlayState` in `src/render/sprites.ts` with optional Wave 4 preview fields.
 */
export interface LineBuilderPreviewState {
  mode: TransitMode;
  color: string;
  stops: Coord[];
  loop: boolean;
  previewPath: Coord[];
  legPaths: Coord[][];
  failedLeg: number;
  hoverStation: Coord | null;
  candidateStations: Coord[];
  hoverPreviewPath?: Coord[];
  insertAt?: number | null;
  hoverLegIndex?: number;
}

function safeHexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!m) return hexToRgb('#38bdf8');
  return hexToRgb('#' + m[1]);
}

function lineBuilderLayerForMode(mode: TransitMode): LayerHint | 'ground' {
  if (mode === 'ferry' || (mode as string) === 'water_taxi') return 'water';
  if (mode === 'metro') return 'ground';
  return isRailMode(mode) ? 'rail' : 'surface';
}

function lineBuilderPreviewSignature(ov: LineBuilderPreviewState): string {
  let s = `${ov.mode}|${ov.color}|${ov.loop ? 1 : 0}|${ov.failedLeg}|${ov.insertAt ?? -1}|${ov.hoverLegIndex ?? -1}|`;
  if (ov.hoverStation) s += `h:${ov.hoverStation.x},${ov.hoverStation.y}|`;
  s += `c:${ov.candidateStations.length}:`;
  for (let i = 0; i < ov.candidateStations.length; i++) {
    const c = ov.candidateStations[i];
    s += `${c.x},${c.y};`;
  }
  s += `s:${ov.stops.length}:`;
  for (let i = 0; i < ov.stops.length; i++) {
    const st = ov.stops[i];
    s += `${st.x},${st.y};`;
  }
  s += `l:${ov.legPaths.length}:`;
  for (let i = 0; i < ov.legPaths.length; i++) {
    const lp = ov.legPaths[i];
    s += `${lp.length}`;
    if (lp.length > 0) {
      const mid = lp[lp.length >> 1];
      s += `@${lp[0].x},${lp[0].y}-${mid.x},${mid.y}-${lp[lp.length - 1].x},${lp[lp.length - 1].y}`;
    }
    s += ';';
  }
  const hp = ov.hoverPreviewPath;
  if (hp && hp.length > 0) {
    const mid = hp[hp.length >> 1];
    s += `hp:${hp.length}@${hp[0].x},${hp[0].y}-${mid.x},${mid.y}-${hp[hp.length - 1].x},${hp[hp.length - 1].y}`;
  }
  const pp = ov.previewPath;
  if (pp && pp.length > 0) {
    s += `pp:${pp.length}@${pp[0].x},${pp[0].y}-${pp[pp.length - 1].x},${pp[pp.length - 1].y}`;
  }
  return s;
}

/**
 * Pure geometry builder for the live 3D transit line builder / editor preview.
 * Draws candidate beacon rings, thick curved leg splines, failed-leg crimson dashes,
 * translucent hover path preview, and stop roundels (with a gold loop-closure ring on Stop 1).
 */
export function buildLineBuilderPreviewGeometry(
  overlay: LineBuilderPreviewState,
  tiles: Tile[][],
  mesh: TerrainMeshCache
): { positions: Float32Array; colors: Float32Array; indices: Uint32Array } {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const hs = { y: 0, hidden: false };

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

  const disc = (x: number, y: number, z: number, r: number, c: [number, number, number], a: number, seg = 14): void => {
    const centre = vert(x, y, z, c, a);
    const first = pos.length / 3;
    for (let i = 0; i < seg; i++) {
      const th = (i / seg) * Math.PI * 2;
      vert(x + Math.cos(th) * r, y, z + Math.sin(th) * r, c, a);
    }
    for (let i = 0; i < seg; i++) idx.push(centre, first + ((i + 1) % seg), first + i);
  };

  const ring = (
    x: number,
    y: number,
    z: number,
    rIn: number,
    rOut: number,
    c: [number, number, number],
    a: number,
    seg = 18
  ): void => {
    const first = pos.length / 3;
    for (let i = 0; i < seg; i++) {
      const th = (i / seg) * Math.PI * 2;
      const co = Math.cos(th);
      const si = Math.sin(th);
      vert(x + co * rIn, y, z + si * rIn, c, a);
      vert(x + co * rOut, y, z + si * rOut, c, a);
    }
    for (let i = 0; i < seg; i++) {
      const n = (i + 1) % seg;
      const i0 = first + i * 2;
      const o0 = i0 + 1;
      const i1 = first + n * 2;
      const o1 = i1 + 1;
      idx.push(i0, o0, o1, i0, o1, i1);
    }
  };

  const emitRibbon = (
    pts: readonly Coord[],
    width: number,
    lift: number,
    colorRgb: [number, number, number],
    alpha: number,
    dashed: boolean,
    dashPeriod = 0.56
  ): void => {
    if (pts.length < 2) return;
    const under = railUnderDeckTiles(overlay.mode, tiles, pts);
    const baseLayer = lineBuilderLayerForMode(overlay.mode);
    const layerAt = (x: number, z: number): LayerHint | 'ground' =>
      under?.has(Math.floor(z) * MAP_SIZE + Math.floor(x)) ? 'surface' : baseLayer;
    const { points: P } = expandTransitOverlayPoints(overlay.mode, tiles, pts, under);
    const n = P.length;
    if (n < 2) return;
    const hw = width * 0.5;
    let prevL = -1;
    let prevR = -1;
    let cumArc = 0;
    for (let k = 0; k < n; k++) {
      const segLen = k > 0 ? Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]) : 0;
      const a = P[Math.max(0, k - 1)];
      const b = P[Math.min(n - 1, k + 1)];
      let dx = b[0] - a[0];
      let dz = b[1] - a[1];
      const len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;
      const nx = -dz;
      const nz = dx;
      const cx = P[k][0];
      const cz = P[k][1];
      const baseY =
        baseLayer === 'ground'
          ? Math.max(
              heightAt(cx, cz, baseLayer),
              heightAt(cx + nx * hw, cz + nz * hw, baseLayer),
              heightAt(cx - nx * hw, cz - nz * hw, baseLayer)
            )
          : heightAt(cx, cz, layerAt(cx, cz));
      const y = baseY + lift;
      const L = vert(cx + nx * hw, y, cz + nz * hw, colorRgb, alpha);
      const R = vert(cx - nx * hw, y, cz - nz * hw, colorRgb, alpha);
      const midArc = cumArc + segLen * 0.5;
      cumArc += segLen;
      const drawSeg = !dashed || (Math.floor(midArc / (dashPeriod * 0.5)) & 1) === 0;
      if (prevL >= 0 && drawSeg) idx.push(prevR, prevL, L, prevR, L, R);
      prevL = L;
      prevR = R;
    }
  };

  const baseLayer = lineBuilderLayerForMode(overlay.mode);
  const lineCol = safeHexToRgb(overlay.color);
  const lineBright: [number, number, number] = [
    Math.min(1, lineCol[0] * 0.78 + 0.22),
    Math.min(1, lineCol[1] * 0.78 + 0.22),
    Math.min(1, lineCol[2] * 0.78 + 0.22),
  ];
  const candidateCol: [number, number, number] = hexToRgb('#38bdf8');
  const gold: [number, number, number] = hexToRgb('#f4c430');
  const darkHalo: [number, number, number] = [0.004, 0.008, 0.018];
  const white: [number, number, number] = [0.92, 0.94, 0.96];
  const crimson: [number, number, number] = hexToRgb('#ef4444');
  const crimsonDark: [number, number, number] = hexToRgb('#1a0404');

  const isFerryMode = overlay.mode === 'ferry' || (overlay.mode as string) === 'water_taxi';
  const stationFootprint = (c: Coord): { cx: number; cz: number; ox: number; oy: number; maxSpan: number; frameR: number } => {
    const t = tiles[c.y]?.[c.x];
    const ox = t?.multiTileOrigin ? t.multiTileOrigin.x : c.x;
    const oy = t?.multiTileOrigin ? t.multiTileOrigin.y : c.y;
    const originTile = tiles[oy]?.[ox];
    const sz = originTile?.multiTileSize ?? t?.multiTileSize;
    if (sz && (sz.w > 1 || sz.h > 1)) {
      const maxSpan = Math.max(sz.w, sz.h);
      const frameR = Math.hypot(sz.w, sz.h) * 0.5 + 0.04;
      return { cx: ox + sz.w * 0.5, cz: oy + sz.h * 0.5, ox, oy, maxSpan, frameR };
    }
    const cg = resolveTransitTileCurveGeom(overlay.mode, tiles, c.x, c.y);
    if (!cg) return { cx: c.x + 0.5, cz: c.y + 0.5, ox: c.x, oy: c.y, maxSpan: 1, frameR: 0.30 };
    return {
      cx: c.x + 0.25 * cg.inPt[0] + 0.5 * cg.ctrlPt[0] + 0.25 * cg.outPt[0],
      cz: c.y + 0.25 * cg.inPt[1] + 0.5 * cg.ctrlPt[1] + 0.25 * cg.outPt[1],
      ox: c.x,
      oy: c.y,
      maxSpan: 1,
      frameR: 0.30,
    };
  };
  const stationWorldXZ = (c: Coord): [number, number] => {
    const fp = stationFootprint(c);
    return [fp.cx, fp.cz];
  };

  const stationY = (wx: number, wz: number, halfSpan = 0.42): number => {
    if (isFerryMode) {
      return Math.max(
        WATER_Y,
        terrainSurfaceHeightAt(mesh, tiles, wx, wz),
        terrainSurfaceHeightAt(mesh, tiles, wx + halfSpan, wz),
        terrainSurfaceHeightAt(mesh, tiles, wx - halfSpan, wz),
        terrainSurfaceHeightAt(mesh, tiles, wx, wz + halfSpan),
        terrainSurfaceHeightAt(mesh, tiles, wx, wz - halfSpan)
      );
    }
    if (baseLayer === 'ground') {
      return Math.max(
        heightAt(wx, wz, baseLayer),
        heightAt(wx + halfSpan, wz, baseLayer),
        heightAt(wx - halfSpan, wz, baseLayer),
        heightAt(wx, wz + halfSpan, baseLayer),
        heightAt(wx, wz - halfSpan, baseLayer)
      );
    }
    return heightAt(wx, wz, baseLayer);
  };

  // 1. Candidate station clickable beacon rings (dark outer halo + bright colored inner ring; gold ring on hoverStation)
  const hSt = overlay.hoverStation;
  const hFp = hSt ? stationFootprint(hSt) : null;
  for (let i = 0; i < overlay.candidateStations.length; i++) {
    const c = overlay.candidateStations[i];
    const fp = stationFootprint(c);
    const isMulti = fp.maxSpan > 1;
    const y = stationY(fp.cx, fp.cz, isMulti ? fp.frameR : 0.42) + TRANSIT_OVERLAY_LIFT + (isMulti ? 0.064 : 0.024);
    const isHover = Boolean(hFp && ((hSt!.x === c.x && hSt!.y === c.y) || (hFp.ox === fp.ox && hFp.oy === fp.oy)));
    if (isMulti) {
      ring(fp.cx, y, fp.cz, fp.frameR - 0.05, fp.frameR + 0.10, darkHalo, 0.80, 28);
      ring(fp.cx, y + 0.002, fp.cz, fp.frameR - 0.02, fp.frameR + 0.07, candidateCol, isHover ? 1.0 : 0.94, 28);
      if (isHover) {
        ring(fp.cx, y + 0.004, fp.cz, fp.frameR + 0.12, fp.frameR + 0.25, gold, 0.98, 28);
      }
    } else {
      ring(fp.cx, y, fp.cz, 0.24, 0.37, darkHalo, 0.78);
      ring(fp.cx, y + 0.002, fp.cz, 0.26, 0.34, candidateCol, isHover ? 1.0 : 0.92);
      if (isHover) {
        ring(fp.cx, y + 0.004, fp.cz, 0.40, 0.52, gold, 0.98);
      }
    }
  }
  // If hoverStation wasn't listed inside candidateStations, still draw its gold target ring
  if (
    hSt &&
    hFp &&
    !overlay.candidateStations.some((c) => {
      const cFp = stationFootprint(c);
      return (c.x === hSt.x && c.y === hSt.y) || (cFp.ox === hFp.ox && cFp.oy === hFp.oy);
    })
  ) {
    const isMulti = hFp.maxSpan > 1;
    const y = stationY(hFp.cx, hFp.cz, isMulti ? hFp.frameR : 0.42) + TRANSIT_OVERLAY_LIFT + (isMulti ? 0.068 : 0.028);
    if (isMulti) ring(hFp.cx, y, hFp.cz, hFp.frameR + 0.11, hFp.frameR + 0.25, gold, 0.98, 28);
    else ring(hFp.cx, y, hFp.cz, 0.38, 0.52, gold, 0.98);
  }

  // 2. Plotted valid legs as thick smooth colored 3D spline ribbons
  const ribbonW = TRANSIT_OVERLAY_WIDTH * 1.4;
  const ribbonLift = TRANSIT_OVERLAY_LIFT + 0.03;
  let drewAnyLeg = false;
  for (let i = 0; i < overlay.legPaths.length; i++) {
    const lp = overlay.legPaths[i];
    if (!lp || lp.length < 2) continue;
    drewAnyLeg = true;
    const isHoverLeg = overlay.hoverLegIndex === i;
    const isInsertLeg = overlay.insertAt !== null && overlay.insertAt !== undefined && i === overlay.insertAt - 1;
    const w = isHoverLeg || isInsertLeg ? ribbonW * 1.28 : ribbonW;
    emitRibbon(lp, w * 1.24, ribbonLift - 0.003, darkHalo, 0.65, false);
    emitRibbon(lp, w, ribbonLift, isInsertLeg ? gold : isHoverLeg ? lineBright : lineCol, isHoverLeg || isInsertLeg ? 1.0 : 0.95, isInsertLeg || overlay.mode === 'metro', 0.56);
  }
  // Fallback when callers pass only previewPath before splitting legPaths
  if (!drewAnyLeg && overlay.previewPath && overlay.previewPath.length >= 2) {
    emitRibbon(overlay.previewPath, ribbonW * 1.22, ribbonLift - 0.003, darkHalo, 0.62, false);
    emitRibbon(overlay.previewPath, ribbonW, ribbonLift, lineCol, 0.94, overlay.mode === 'metro', 0.62);
  }

  // 3. Hover preview path (lighter translucent dashed colored spline before clicking)
  if (overlay.hoverPreviewPath && overlay.hoverPreviewPath.length >= 2) {
    emitRibbon(
      overlay.hoverPreviewPath,
      TRANSIT_OVERLAY_WIDTH * 1.15,
      TRANSIT_OVERLAY_LIFT + 0.036,
      lineBright,
      0.62,
      true,
      0.52
    );
  }

  // 4. Failed leg: high-contrast crimson dashed line between stops[failedLeg] and next stop (wrapping if loop)
  if (overlay.failedLeg >= 0 && overlay.failedLeg < overlay.stops.length) {
    const nextIdx = overlay.loop
      ? (overlay.failedLeg + 1) % overlay.stops.length
      : overlay.failedLeg + 1;
    if (nextIdx >= 0 && nextIdx < overlay.stops.length && nextIdx !== overlay.failedLeg) {
      const a = overlay.stops[overlay.failedLeg];
      const b = overlay.stops[nextIdx];
      const [ax, az] = stationWorldXZ(a);
      const [bx, bz] = stationWorldXZ(b);
      const dx = bx - ax;
      const dz = bz - az;
      const dist = Math.hypot(dx, dz) || 1;
      const steps = Math.max(8, Math.ceil(dist * 3.5));
      const nx = -dz / dist;
      const nz = dx / dist;
      const liftF = TRANSIT_OVERLAY_LIFT + 0.042;
      const hwDark = TRANSIT_OVERLAY_WIDTH * 0.92;
      const hwRed = TRANSIT_OVERLAY_WIDTH * 0.64;
      let prevDL = -1;
      let prevDR = -1;
      let prevRL = -1;
      let prevRR = -1;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const wx = ax + dx * t;
        const wz = az + dz * t;
        const by = isFerryMode ? Math.max(WATER_Y, terrainSurfaceHeightAt(mesh, tiles, wx, wz)) : heightAt(wx, wz, baseLayer);
        const dl = vert(wx + nx * hwDark, by + liftF - 0.002, wz + nz * hwDark, crimsonDark, 0.85);
        const dr = vert(wx - nx * hwDark, by + liftF - 0.002, wz - nz * hwDark, crimsonDark, 0.85);
        const rl = vert(wx + nx * hwRed, by + liftF, wz + nz * hwRed, crimson, 0.98);
        const rr = vert(wx - nx * hwRed, by + liftF, wz - nz * hwRed, crimson, 0.98);
        const arc = t * dist;
        const onDash = (Math.floor(arc / 0.34) & 1) === 0;
        if (prevDL >= 0 && onDash) {
          idx.push(prevDR, prevDL, dl, prevDR, dl, dr);
          idx.push(prevRR, prevRL, rl, prevRR, rl, rr);
        }
        prevDL = dl;
        prevDR = dr;
        prevRL = rl;
        prevRR = rr;
      }
    }
  }

  // 5. Plotted stop roundels (Stop 0 / Stop 1 carries a gold outer ring inviting Circle Loop closure)
  const stopLift = TRANSIT_OVERLAY_LIFT + 0.045;
  for (let i = 0; i < overlay.stops.length; i++) {
    const st = overlay.stops[i];
    const fp = stationFootprint(st);
    const isMulti = fp.maxSpan > 1;
    const y = stationY(fp.cx, fp.cz, isMulti ? fp.frameR : 0.42) + stopLift + (isMulti ? 0.036 : 0);
    if (isMulti) {
      if (i === 0) {
        ring(fp.cx, y, fp.cz, fp.frameR - 0.04, fp.frameR + 0.24, darkHalo, 0.92, 28);
        ring(fp.cx, y + 0.002, fp.cz, fp.frameR + 0.11, fp.frameR + 0.21, gold, 1.0, 28);
        ring(fp.cx, y + 0.004, fp.cz, fp.frameR - 0.01, fp.frameR + 0.11, white, 0.98, 28);
        ring(fp.cx, y + 0.006, fp.cz, fp.frameR + 0.02, fp.frameR + 0.08, lineCol, 1.0, 28);
      } else {
        ring(fp.cx, y, fp.cz, fp.frameR - 0.04, fp.frameR + 0.14, darkHalo, 0.92, 28);
        ring(fp.cx, y + 0.002, fp.cz, fp.frameR - 0.01, fp.frameR + 0.11, white, 0.98, 28);
        ring(fp.cx, y + 0.004, fp.cz, fp.frameR + 0.02, fp.frameR + 0.08, lineCol, 1.0, 28);
      }
    } else if (i === 0) {
      disc(fp.cx, y, fp.cz, 0.30, darkHalo, 0.92);
      disc(fp.cx, y + 0.002, fp.cz, 0.27, gold, 1.0);
      disc(fp.cx, y + 0.004, fp.cz, 0.20, white, 0.98);
      disc(fp.cx, y + 0.006, fp.cz, 0.135, lineCol, 1.0);
    } else {
      disc(fp.cx, y, fp.cz, 0.24, darkHalo, 0.92);
      disc(fp.cx, y + 0.002, fp.cz, 0.195, white, 0.98);
      disc(fp.cx, y + 0.004, fp.cz, 0.13, lineCol, 1.0);
    }
  }

  return {
    positions: new Float32Array(pos),
    colors: new Float32Array(col),
    indices: new Uint32Array(idx),
  };
}

/**
 * Interactive 3D preview overlay rendered above the static transit overlay while building or editing a line.
 */
export class LineBuilderPreview3D {
  public readonly mesh: THREE.Mesh;
  private readonly mat: THREE.MeshBasicMaterial;
  private lastSig = '';
  private lastVersion = -1;
  private lastTiles: unknown = null;
  private lastBuildSec = -1e9;
  private hasGeo = false;

  constructor(scene: THREE.Scene) {
    this.mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.mat);
    this.mesh.name = 'overlay-line-builder-preview';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 24;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    scene.add(this.mesh);
  }

  public update(
    overlay: LineBuilderPreviewState | null,
    state: WorldState,
    terrain: TerrainMeshCache,
    nowSec: number
  ): void {
    if (!overlay) {
      this.mesh.visible = false;
      this.hasGeo = false;
      this.lastSig = '';
      return;
    }
    const sig = lineBuilderPreviewSignature(overlay);
    const stale =
      !this.hasGeo ||
      sig !== this.lastSig ||
      this.lastTiles !== state.tiles ||
      (state.renderDirtyVersion !== this.lastVersion && nowSec - this.lastBuildSec >= 0.5);
    if (stale) {
      const data = buildLineBuilderPreviewGeometry(overlay, state.tiles, terrain);
      this.mesh.geometry.dispose();
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
      g.setAttribute('color', new THREE.BufferAttribute(data.colors, 4));
      g.setIndex(new THREE.BufferAttribute(data.indices, 1));
      this.mesh.geometry = g;
      this.lastSig = sig;
      this.lastVersion = state.renderDirtyVersion;
      this.lastTiles = state.tiles;
      this.lastBuildSec = nowSec;
      this.hasGeo = true;
    }
    this.mat.opacity = 1;
    this.mesh.visible = this.hasGeo;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
    this.mesh.removeFromParent();
  }
}
