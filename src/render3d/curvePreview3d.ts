/**
 * 3D Curve Preview Overlay (M5b / F16):
 * Renders a smooth, terrain- and bridge-draped Bezier corridor preview directly in the Three.js scene
 * so foreground buildings naturally occlude it, following `.claude/skills/add-3d-overlay/SKILL.md`.
 */
import * as THREE from 'three';
import type { Coord, CorridorDragPlan, CurveTileGeom, Tile, ToolId } from '../types.ts';
import type { TerrainMeshCache } from '../render/terrainMesh.ts';
import { BRIDGE_DECK_Y, ELEV_UNIT, HIGHWAY_DECK_H, ROAD_LIFT, isWaterTile } from './coords3d.ts';
import { TERRAIN_LIFT, isOverlayRoadTile, roadHeight } from './overlays3d.ts';
import { surfaceRoadYAt } from './roads/splines.ts';
import { terrainSurfaceHeightAt } from './terrainField.ts';

export type CurvePreviewHeightSampler = (x: number, z: number, tx: number, ty: number) => number;
export type CurvePreviewElevationMode = 'surface' | 'viaduct' | 'subway';

export const SUBWAY_PREVIEW_LIFT = 0.04;

export interface CurvePreviewGeometry {
  positions: number[];
  colors: number[];
  indices: number[];
  vertexCount: number;
}

export interface CurvePreviewBuildOpts {
  valid?: boolean;
  halfWidth?: number;
  tool?: ToolId;
  elevationMode?: CurvePreviewElevationMode;
}

export function resolveCurvePreviewElevationMode(
  toolOrMode?: ToolId | CurvePreviewElevationMode,
  explicitMode?: CurvePreviewElevationMode
): CurvePreviewElevationMode {
  if (explicitMode === 'surface' || explicitMode === 'viaduct' || explicitMode === 'subway') {
    return explicitMode;
  }
  if (toolOrMode === 'surface' || toolOrMode === 'viaduct' || toolOrMode === 'subway') {
    return toolOrMode;
  }
  if (toolOrMode === 'civ_el_rail') return 'viaduct';
  if (toolOrMode === 'civ_subway') return 'subway';
  return 'surface';
}

export function makeCurvePreviewHeightSampler(
  tiles: Tile[][],
  meshCache: TerrainMeshCache,
  plan: CorridorDragPlan | null,
  elevationMode: CurvePreviewElevationMode = 'surface'
): CurvePreviewHeightSampler {
  if (elevationMode === 'viaduct') {
    return (x, z, tx, ty) => {
      const t = tiles[ty]?.[tx];
      const surf = terrainSurfaceHeightAt(meshCache, tiles, x, z);
      const base = isWaterTile(t) ? Math.max(ELEV_UNIT, surf) : surf;
      return base + HIGHWAY_DECK_H;
    };
  }
  if (elevationMode === 'subway') {
    return (x, z) => {
      const surf = terrainSurfaceHeightAt(meshCache, tiles, x, z) + SUBWAY_PREVIEW_LIFT;
      const road = surfaceRoadYAt(meshCache, tiles, x, z) + 0.028;
      return Math.max(surf, road);
    };
  }
  const bridgeKeys = new Set<string>();
  if (plan) {
    for (const sp of plan.bridgeSpans) {
      for (const c of sp.coords) bridgeKeys.add(`${c.x},${c.y}`);
    }
  }
  return (x, z, tx, ty) => {
    const t = tiles[ty]?.[tx];
    if (bridgeKeys.has(`${tx},${ty}`)) {
      return Math.max(BRIDGE_DECK_Y, terrainSurfaceHeightAt(meshCache, tiles, x, z) + ROAD_LIFT) + 0.04;
    }
    if (t && isOverlayRoadTile(t)) {
      return roadHeight(meshCache, tiles, t, x, z) + 0.025;
    }
    return Math.max(terrainSurfaceHeightAt(meshCache, tiles, x, z), surfaceRoadYAt(meshCache, tiles, x, z)) + TERRAIN_LIFT + 0.02;
  };
}

function srgbToLin(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function clampCoord(v: number, tx: number): number {
  if (!Number.isFinite(v)) return tx + 0.5;
  return v;
}

function pushRibbon(
  pos: number[],
  col: number[],
  idx: number[],
  pts: ReadonlyArray<{ x: number; y: number; z: number; nx: number; nz: number; r: number; g: number; b: number }>,
  halfW: number,
  offset = 0
): void {
  if (pts.length < 2) return;
  const base = pos.length / 3;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const lo = offset - halfW;
    const hi = offset + halfW;
    pos.push(p.x + p.nx * lo, p.y, p.z + p.nz * lo);
    col.push(p.r, p.g, p.b);
    pos.push(p.x + p.nx * hi, p.y, p.z + p.nz * hi);
    col.push(p.r, p.g, p.b);
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const a = base + i * 2;
    idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
  }
}

function pushDashedRibbon(
  pos: number[],
  col: number[],
  idx: number[],
  pts: ReadonlyArray<{ x: number; y: number; z: number; nx: number; nz: number; r: number; g: number; b: number }>,
  halfW: number,
  dashPeriod = 0.42
): void {
  if (pts.length < 2) return;
  const base = pos.length / 3;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    pos.push(p.x - p.nx * halfW, p.y, p.z - p.nz * halfW);
    col.push(p.r, p.g, p.b);
    pos.push(p.x + p.nx * halfW, p.y, p.z + p.nz * halfW);
    col.push(p.r, p.g, p.b);
  }
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const segLen = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    const midS = acc + segLen * 0.5;
    acc += segLen;
    if (Math.floor(midS / dashPeriod) % 2 === 0) {
      const a = base + i * 2;
      idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
  }
}

function pushHandleDiamond(
  pos: number[],
  col: number[],
  idx: number[],
  cx: number,
  cz: number,
  tx: number,
  ty: number,
  radius: number,
  r: number,
  g: number,
  b: number,
  h: CurvePreviewHeightSampler
): void {
  const base = pos.length / 3;
  const yC = h(cx, cz, tx, ty) + 0.015;
  pos.push(cx, yC, cz);
  col.push(r, g, b);
  const corners: Array<[number, number]> = [
    [cx, cz - radius],
    [cx + radius, cz],
    [cx, cz + radius],
    [cx - radius, cz],
  ];
  for (const [px, pz] of corners) {
    pos.push(px, h(px, pz, tx, ty) + 0.015, pz);
    col.push(r, g, b);
  }
  idx.push(base, base + 1, base + 2, base, base + 2, base + 3, base, base + 3, base + 4, base, base + 4, base + 1);
}

/**
 * Pure geometry builder for curved corridor previews (zero Three.js or DOM dependencies).
 */
export function buildCurvePreviewGeometry(
  plan: CorridorDragPlan | null,
  h: CurvePreviewHeightSampler,
  opts?: CurvePreviewBuildOpts
): CurvePreviewGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  if (!plan || plan.mode !== 'curve' || plan.coords.length === 0) {
    return { positions, colors, indices, vertexCount: 0 };
  }

  const elevationMode = resolveCurvePreviewElevationMode(opts?.tool, opts?.elevationMode);
  const valid = opts?.valid ?? plan.valid;
  const defaultHalfW = elevationMode === 'viaduct' ? 0.29 : elevationMode === 'subway' ? 0.26 : 0.33;
  const halfW = opts?.halfWidth ?? defaultHalfW;

  const bridgeKeys = new Set<string>();
  for (const sp of plan.bridgeSpans) {
    for (const c of sp.coords) bridgeKeys.add(`${c.x},${c.y}`);
  }
  const tunnelKeys = new Set<string>();
  for (const bore of plan.tunnelBores) {
    for (const c of [bore.entry, ...bore.interior, bore.exit]) tunnelKeys.add(`${c.x},${c.y}`);
  }

  const spine: Array<{ x: number; y: number; z: number; nx: number; nz: number; r: number; g: number; b: number }> = [];
  const subSegs = elevationMode === 'subway' ? 6 : 4;

  for (let i = 0; i < plan.coords.length; i++) {
    const c = plan.coords[i];
    const k = `${c.x},${c.y}`;
    const cg: CurveTileGeom | undefined = plan.curveGeomByKey?.get(k);

    let r = srgbToLin(0.13);
    let g = srgbToLin(0.83);
    let b = srgbToLin(0.93);
    if (!valid) {
      r = srgbToLin(0.97);
      g = srgbToLin(0.44);
      b = srgbToLin(0.44);
    } else if (elevationMode === 'subway') {
      r = srgbToLin(0.06);
      g = srgbToLin(0.78);
      b = srgbToLin(0.95);
    } else if (elevationMode === 'viaduct') {
      r = srgbToLin(0.24);
      g = srgbToLin(0.78);
      b = srgbToLin(0.98);
    } else if (bridgeKeys.has(k)) {
      r = srgbToLin(0.38);
      g = srgbToLin(0.65);
      b = srgbToLin(0.98);
    } else if (tunnelKeys.has(k)) {
      r = srgbToLin(0.98);
      g = srgbToLin(0.75);
      b = srgbToLin(0.14);
    }

    if (cg) {
      const p0x = c.x + clampCoord(cg.inPt[0], 0);
      const p0z = c.y + clampCoord(cg.inPt[1], 0);
      const p1x = c.x + clampCoord(cg.ctrlPt[0], 0);
      const p1z = c.y + clampCoord(cg.ctrlPt[1], 0);
      const p2x = c.x + clampCoord(cg.outPt[0], 0);
      const p2z = c.y + clampCoord(cg.outPt[1], 0);

      const startS = i === 0 ? 0 : 1;
      for (let s = startS; s <= subSegs; s++) {
        const u = s / subSegs;
        const mu = 1 - u;
        const wx = mu * mu * p0x + 2 * mu * u * p1x + u * u * p2x;
        const wz = mu * mu * p0z + 2 * mu * u * p1z + u * u * p2z;
        let dx = 2 * mu * (p1x - p0x) + 2 * u * (p2x - p1x);
        let dz = 2 * mu * (p1z - p0z) + 2 * u * (p2z - p1z);
        if (s === 0) {
          dx = cg.tIn[0];
          dz = cg.tIn[1];
        } else if (s === subSegs) {
          dx = cg.tOut[0];
          dz = cg.tOut[1];
        }
        const dl = Math.hypot(dx, dz) || 1;
        dx /= dl;
        dz /= dl;
        const wy = h(wx, wz, c.x, c.y);
        spine.push({ x: wx, y: wy, z: wz, nx: -dz, nz: dx, r, g, b });
      }
    } else {
      const wx = c.x + 0.5;
      const wz = c.y + 0.5;
      const prev = plan.coords[Math.max(0, i - 1)];
      const next = plan.coords[Math.min(plan.coords.length - 1, i + 1)];
      const dx = next.x - prev.x || 1;
      const dz = next.y - prev.y || 0;
      const dl = Math.hypot(dx, dz) || 1;
      const wy = h(wx, wz, c.x, c.y);
      spine.push({ x: wx, y: wy, z: wz, nx: -dz / dl, nz: dx / dl, r, g, b });
    }
  }

  if (spine.length >= 2) {
    if (elevationMode === 'subway') {
      // Soft X-ray underground bore glow + dashed ice-cyan centerline guide + crisp twin bore rails
      pushRibbon(positions, colors, indices, spine, halfW * 1.12);
      const dashPts = spine.map((p) => ({
        ...p,
        y: p.y + 0.003,
        r: srgbToLin(valid ? 0.42 : 1.0),
        g: srgbToLin(valid ? 0.96 : 0.56),
        b: srgbToLin(valid ? 1.0 : 0.56),
      }));
      pushDashedRibbon(positions, colors, indices, dashPts, halfW * 0.56, 0.38);
      const railPts = spine.map((p) => ({
        ...p,
        y: p.y + 0.005,
        r: srgbToLin(valid ? 0.22 : 1.0),
        g: srgbToLin(valid ? 0.93 : 0.62),
        b: srgbToLin(valid ? 0.99 : 0.62),
      }));
      pushRibbon(positions, colors, indices, railPts, 0.03, halfW);
      pushRibbon(positions, colors, indices, railPts, 0.03, -halfW);
    } else if (elevationMode === 'viaduct') {
      // Elevated viaduct deck preview ribbon + parapet edge rails + twin track guide threads
      pushRibbon(positions, colors, indices, spine, halfW);
      const railPts = spine.map((p) => ({
        ...p,
        y: p.y + 0.005,
        r: srgbToLin(valid ? 0.62 : 1.0),
        g: srgbToLin(valid ? 0.95 : 0.62),
        b: srgbToLin(valid ? 1.0 : 0.62),
      }));
      pushRibbon(positions, colors, indices, railPts, 0.032, halfW);
      pushRibbon(positions, colors, indices, railPts, 0.032, -halfW);
      if (valid) {
        const trackOff = Math.min(0.125, halfW * 0.46);
        pushRibbon(positions, colors, indices, railPts, 0.015, trackOff);
        pushRibbon(positions, colors, indices, railPts, 0.015, -trackOff);
      }
    } else {
      // Translucent centerline body
      pushRibbon(positions, colors, indices, spine, halfW);
      // Crisp bright edge rails
      const railPts = spine.map((p) => ({
        ...p,
        y: p.y + 0.005,
        r: srgbToLin(valid ? 0.45 : 1.0),
        g: srgbToLin(valid ? 0.96 : 0.62),
        b: srgbToLin(valid ? 0.72 : 0.62),
      }));
      pushRibbon(positions, colors, indices, railPts, 0.032, halfW);
      pushRibbon(positions, colors, indices, railPts, 0.032, -halfW);
    }
  } else if (plan.coords.length === 1) {
    const c = plan.coords[0];
    pushHandleDiamond(positions, colors, indices, c.x + 0.5, c.y + 0.5, c.x, c.y, 0.42, srgbToLin(0.29), srgbToLin(0.87), srgbToLin(0.5), h);
  }

  // Control polygon legs + Start / Control / End handle diamonds
  if (plan.curve) {
    const { start, control, end } = plan.curve;
    const addLeg = (a: { x: number; y: number }, b: { x: number; y: number }) => {
      const ax = a.x + 0.5;
      const az = a.y + 0.5;
      const bx = b.x + 0.5;
      const bz = b.y + 0.5;
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 0.25) return;
      const nx = -dz / len;
      const nz = dx / len;
      const steps = Math.max(2, Math.min(24, Math.ceil(len * 2)));
      const legPts: Array<{ x: number; y: number; z: number; nx: number; nz: number; r: number; g: number; b: number }> = [];
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const wx = ax + dx * u;
        const wz = az + dz * u;
        const tx = Math.max(0, Math.floor(wx));
        const ty = Math.max(0, Math.floor(wz));
        legPts.push({ x: wx, y: h(wx, wz, tx, ty) + 0.01, z: wz, nx, nz, r: srgbToLin(0.98), g: srgbToLin(0.8), b: srgbToLin(0.08) });
      }
      pushRibbon(positions, colors, indices, legPts, 0.028);
    };
    addLeg(start, control);
    addLeg(control, end);
    pushHandleDiamond(positions, colors, indices, start.x + 0.5, start.y + 0.5, start.x, start.y, 0.24, srgbToLin(0.29), srgbToLin(0.87), srgbToLin(0.5), h);
    pushHandleDiamond(positions, colors, indices, control.x + 0.5, control.y + 0.5, control.x, control.y, 0.26, srgbToLin(0.98), srgbToLin(0.8), srgbToLin(0.08), h);
    pushHandleDiamond(positions, colors, indices, end.x + 0.5, end.y + 0.5, end.x, end.y, 0.24, srgbToLin(0.22), srgbToLin(0.82), srgbToLin(0.95), h);
  }

  return { positions, colors, indices, vertexCount: positions.length / 3 };
}

/**
 * Pure geometry builder for a secondary parallel corridor preview path (zero Three.js or DOM dependencies).
 * Renders in a distinct crisp cyan-blue tint with dashed centerline & bright rails so players can align
 * twin highways or rail+avenue corridors before releasing the drag.
 */
export function buildSecondaryPreviewGeometry(
  coords: readonly Coord[] | null,
  h: CurvePreviewHeightSampler,
  opts?: { halfWidth?: number; valid?: boolean }
): CurvePreviewGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  if (!coords || coords.length === 0) {
    return { positions, colors, indices, vertexCount: 0 };
  }

  const valid = opts?.valid ?? true;
  const halfW = opts?.halfWidth ?? 0.30;
  const lift = 0.006;

  if (coords.length === 1) {
    const c = coords[0];
    pushHandleDiamond(
      positions,
      colors,
      indices,
      c.x + 0.5,
      c.y + 0.5,
      c.x,
      c.y,
      0.38,
      srgbToLin(valid ? 0.14 : 0.97),
      srgbToLin(valid ? 0.80 : 0.44),
      srgbToLin(valid ? 0.98 : 0.44),
      (x, z, tx, ty) => h(x, z, tx, ty) + lift
    );
    return { positions, colors, indices, vertexCount: positions.length / 3 };
  }

  const spine: Array<{ x: number; y: number; z: number; nx: number; nz: number; r: number; g: number; b: number }> = [];
  const br = srgbToLin(valid ? 0.09 : 0.97);
  const bg = srgbToLin(valid ? 0.72 : 0.44);
  const bb = srgbToLin(valid ? 0.96 : 0.44);
  for (let i = 0; i < coords.length; i++) {
    const c = coords[i];
    const wx = c.x + 0.5;
    const wz = c.y + 0.5;
    const prev = coords[Math.max(0, i - 1)];
    const next = coords[Math.min(coords.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dz = next.y - prev.y;
    const dl = Math.hypot(dx, dz) || 1;
    const wy =
      Math.max(
        h(wx, wz, c.x, c.y),
        h(c.x, c.y, c.x, c.y),
        h(c.x + 1, c.y, c.x, c.y),
        h(c.x + 1, c.y + 1, c.x, c.y),
        h(c.x, c.y + 1, c.x, c.y)
      ) + lift;
    spine.push({ x: wx, y: wy, z: wz, nx: -dz / dl, nz: dx / dl, r: br, g: bg, b: bb });
  }

  pushRibbon(positions, colors, indices, spine, halfW);
  const dashPts = spine.map((p) => ({
    ...p,
    y: p.y + 0.003,
    r: srgbToLin(valid ? 0.82 : 1.0),
    g: srgbToLin(valid ? 0.97 : 0.70),
    b: srgbToLin(valid ? 1.0 : 0.70),
  }));
  pushDashedRibbon(positions, colors, indices, dashPts, Math.max(0.035, halfW * 0.16), 0.36);
  const railPts = spine.map((p) => ({
    ...p,
    y: p.y + 0.005,
    r: srgbToLin(valid ? 0.66 : 1.0),
    g: srgbToLin(valid ? 0.93 : 0.62),
    b: srgbToLin(valid ? 1.0 : 0.62),
  }));
  pushRibbon(positions, colors, indices, railPts, 0.030, halfW);
  pushRibbon(positions, colors, indices, railPts, 0.030, -halfW);

  return { positions, colors, indices, vertexCount: positions.length / 3 };
}

export class CurvePreview3D {
  public readonly group = new THREE.Group();
  private readonly mesh: THREE.Mesh;
  private readonly mat: THREE.MeshBasicMaterial;
  private readonly xrayMesh: THREE.Mesh;
  private readonly xrayMat: THREE.MeshBasicMaterial;
  private readonly secondaryMesh: THREE.Mesh;
  private readonly secondaryMat: THREE.MeshBasicMaterial;
  private lastPlan: CorridorDragPlan | null = null;
  private lastValid = true;
  private lastHalfW = 0.33;
  private lastMode: CurvePreviewElevationMode = 'surface';
  private lastTiles: Tile[][] | null = null;
  private lastMeshCache: TerrainMeshCache | null = null;
  private lastSecondaryCoords: readonly Coord[] | null = null;
  private lastSecondarySig = '';
  private lastSecondaryValid: boolean | undefined = undefined;
  private hasGeo = false;
  private hasSecondaryGeo = false;

  constructor(scene: THREE.Scene) {
    this.group.name = 'curve-preview-3d';
    this.group.visible = false;
    this.mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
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
    this.mesh.name = 'overlay-curve-preview';
    this.mesh.renderOrder = 38;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;

    this.xrayMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      depthTest: false,
      fog: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    this.xrayMesh = new THREE.Mesh(this.mesh.geometry, this.xrayMat);
    this.xrayMesh.name = 'overlay-curve-preview-xray';
    this.xrayMesh.renderOrder = 39;
    this.xrayMesh.frustumCulled = false;
    this.xrayMesh.castShadow = false;
    this.xrayMesh.receiveShadow = false;
    this.xrayMesh.visible = false;

    this.secondaryMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.secondaryMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.secondaryMat);
    this.secondaryMesh.name = 'overlay-curve-preview-secondary';
    this.secondaryMesh.renderOrder = 39;
    this.secondaryMesh.frustumCulled = false;
    this.secondaryMesh.castShadow = false;
    this.secondaryMesh.receiveShadow = false;
    this.secondaryMesh.visible = false;

    this.group.add(this.mesh, this.xrayMesh, this.secondaryMesh);
    scene.add(this.group);
  }

  public get active(): boolean {
    return this.hasGeo || this.hasSecondaryGeo;
  }

  public set(
    plan: CorridorDragPlan | null,
    tiles: Tile[][],
    meshCache: TerrainMeshCache,
    valid: boolean,
    halfWidth = 0.33,
    toolOrMode?: ToolId | CurvePreviewElevationMode
  ): void {
    const normalized = plan && plan.mode === 'curve' ? plan : null;
    const mode = resolveCurvePreviewElevationMode(toolOrMode);
    this.lastTiles = tiles;
    this.lastMeshCache = meshCache;
    if (
      normalized === this.lastPlan &&
      valid === this.lastValid &&
      halfWidth === this.lastHalfW &&
      mode === this.lastMode
    ) {
      return;
    }
    this.lastPlan = normalized;
    this.lastValid = valid;
    this.lastHalfW = halfWidth;
    this.lastMode = mode;

    const sampler = makeCurvePreviewHeightSampler(tiles, meshCache, normalized, mode);

    const geo = buildCurvePreviewGeometry(normalized, sampler, { valid, halfWidth, elevationMode: mode });
    this.mesh.geometry.dispose();
    const buf = new THREE.BufferGeometry();
    if (geo.vertexCount > 0 && geo.indices.length > 0) {
      buf.setAttribute('position', new THREE.BufferAttribute(new Float32Array(geo.positions), 3));
      buf.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geo.colors), 3));
      buf.setIndex(geo.indices);
      this.hasGeo = true;
    } else {
      this.hasGeo = false;
    }
    this.mesh.geometry = buf;
    this.xrayMesh.geometry = buf;
    this.xrayMesh.visible = this.hasGeo && mode === 'subway';
    if (this.lastSecondaryCoords && this.lastSecondaryCoords.length > 0) {
      this.rebuildSecondary(this.lastSecondaryCoords, tiles, meshCache, Math.min(halfWidth, 0.32), mode, this.lastSecondaryValid ?? valid);
    }
    this.group.visible = this.hasGeo || this.hasSecondaryGeo;
  }

  /**
   * Displays a crisp cyan-blue live preview for the parallel offset corridor during twin-road or
   * rail+avenue corridor drags. Pass `null` or `[]` to clear. Optional `tiles`/`meshCache` default
   * to the context provided to the most recent `set(...)` call.
   */
  public setSecondaryCoords(
    coords: readonly Coord[] | null,
    tiles?: Tile[][],
    meshCache?: TerrainMeshCache,
    halfWidth?: number,
    elevationMode?: CurvePreviewElevationMode,
    valid?: boolean
  ): void {
    const useCoords = coords && coords.length > 0 ? coords : null;
    this.lastSecondaryCoords = useCoords;
    this.lastSecondaryValid = useCoords ? valid : undefined;
    if (!useCoords) {
      if (this.hasSecondaryGeo || this.lastSecondarySig !== '') {
        this.secondaryMesh.geometry.dispose();
        this.secondaryMesh.geometry = new THREE.BufferGeometry();
        this.hasSecondaryGeo = false;
        this.secondaryMesh.visible = false;
        this.lastSecondarySig = '';
        this.group.visible = this.hasGeo;
      }
      return;
    }
    const tGrid = tiles ?? this.lastTiles;
    const mCache = meshCache ?? this.lastMeshCache;
    if (!tGrid || !mCache) return;
    const hw = halfWidth ?? Math.min(this.lastHalfW, 0.32);
    const mode = elevationMode ?? this.lastMode;
    const isValid = valid ?? this.lastValid;
    const first = useCoords[0];
    const last = useCoords[useCoords.length - 1];
    const mid = useCoords[useCoords.length >> 1];
    const sig = `${useCoords.length}:${first.x},${first.y}:${mid.x},${mid.y}:${last.x},${last.y}:${hw.toFixed(3)}:${mode}:${isValid ? 1 : 0}`;
    if (sig === this.lastSecondarySig) return;
    this.lastSecondarySig = sig;
    this.rebuildSecondary(useCoords, tGrid, mCache, hw, mode, isValid);
    this.group.visible = this.hasGeo || this.hasSecondaryGeo;
  }

  private rebuildSecondary(
    coords: readonly Coord[],
    tiles: Tile[][],
    meshCache: TerrainMeshCache,
    halfWidth: number,
    mode: CurvePreviewElevationMode,
    valid: boolean
  ): void {
    const sampler = makeCurvePreviewHeightSampler(tiles, meshCache, null, mode);
    const geo = buildSecondaryPreviewGeometry(coords, sampler, { halfWidth, valid });
    this.secondaryMesh.geometry.dispose();
    const buf = new THREE.BufferGeometry();
    if (geo.vertexCount > 0 && geo.indices.length > 0) {
      buf.setAttribute('position', new THREE.BufferAttribute(new Float32Array(geo.positions), 3));
      buf.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geo.colors), 3));
      buf.setIndex(geo.indices);
      this.hasSecondaryGeo = true;
    } else {
      this.hasSecondaryGeo = false;
    }
    this.secondaryMesh.geometry = buf;
    this.secondaryMesh.visible = this.hasSecondaryGeo;
  }

  public update(timeSec: number): void {
    if (!this.hasGeo && !this.hasSecondaryGeo) return;
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 4);
    if (this.lastMode === 'subway') {
      this.mat.opacity = 0.66 + 0.18 * pulse;
      this.xrayMat.opacity = 0.22 + 0.1 * pulse;
    } else {
      this.mat.opacity = 0.72 + 0.14 * pulse;
    }
    if (this.hasSecondaryGeo) {
      this.secondaryMat.opacity = 0.62 + 0.16 * pulse;
    }
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.secondaryMesh.geometry.dispose();
    this.mat.dispose();
    this.xrayMat.dispose();
    this.secondaryMat.dispose();
    this.group.removeFromParent();
  }
}
