/**
 * 3D Curve Preview Overlay (M5b / F16):
 * Renders a smooth, terrain- and bridge-draped Bezier corridor preview directly in the Three.js scene
 * so foreground buildings naturally occlude it, following `.claude/skills/add-3d-overlay/SKILL.md`.
 */
import * as THREE from 'three';
import type { CorridorDragPlan, CurveTileGeom, Tile } from '../types.ts';
import type { TerrainMeshCache } from '../render/terrainMesh.ts';
import { BRIDGE_DECK_Y, ROAD_LIFT } from './coords3d.ts';
import { TERRAIN_LIFT, isOverlayRoadTile, roadHeight } from './overlays3d.ts';
import { surfaceRoadYAt } from './roads/splines.ts';
import { terrainSurfaceHeightAt } from './terrainField.ts';

export type CurvePreviewHeightSampler = (x: number, z: number, tx: number, ty: number) => number;

export interface CurvePreviewGeometry {
  positions: number[];
  colors: number[];
  indices: number[];
  vertexCount: number;
}

export interface CurvePreviewBuildOpts {
  valid?: boolean;
  halfWidth?: number;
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

  const valid = opts?.valid ?? plan.valid;
  const halfW = opts?.halfWidth ?? 0.33;

  const bridgeKeys = new Set<string>();
  for (const sp of plan.bridgeSpans) {
    for (const c of sp.coords) bridgeKeys.add(`${c.x},${c.y}`);
  }
  const tunnelKeys = new Set<string>();
  for (const bore of plan.tunnelBores) {
    for (const c of [bore.entry, ...bore.interior, bore.exit]) tunnelKeys.add(`${c.x},${c.y}`);
  }

  const spine: Array<{ x: number; y: number; z: number; nx: number; nz: number; r: number; g: number; b: number }> = [];
  const subSegs = 4;

  for (let i = 0; i < plan.coords.length; i++) {
    const c = plan.coords[i];
    const k = `${c.x},${c.y}`;
    const cg: CurveTileGeom | undefined = plan.curveGeomByKey?.get(k);

    let r = 0.13;
    let g = 0.83;
    let b = 0.93;
    if (!valid) {
      r = 0.97;
      g = 0.44;
      b = 0.44;
    } else if (bridgeKeys.has(k)) {
      r = 0.38;
      g = 0.65;
      b = 0.98;
    } else if (tunnelKeys.has(k)) {
      r = 0.98;
      g = 0.75;
      b = 0.14;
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
    // Translucent centerline body
    pushRibbon(positions, colors, indices, spine, halfW);
    // Crisp bright edge rails
    const railPts = spine.map((p) => ({
      ...p,
      y: p.y + 0.005,
      r: valid ? 0.45 : 1.0,
      g: valid ? 0.96 : 0.62,
      b: valid ? 0.72 : 0.62,
    }));
    pushRibbon(positions, colors, indices, railPts, 0.032, halfW);
    pushRibbon(positions, colors, indices, railPts, 0.032, -halfW);
  } else if (plan.coords.length === 1) {
    const c = plan.coords[0];
    pushHandleDiamond(positions, colors, indices, c.x + 0.5, c.y + 0.5, c.x, c.y, 0.42, 0.29, 0.87, 0.5, h);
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
        legPts.push({ x: wx, y: h(wx, wz, tx, ty) + 0.01, z: wz, nx, nz, r: 0.98, g: 0.8, b: 0.08 });
      }
      pushRibbon(positions, colors, indices, legPts, 0.028);
    };
    addLeg(start, control);
    addLeg(control, end);
    pushHandleDiamond(positions, colors, indices, start.x + 0.5, start.y + 0.5, start.x, start.y, 0.24, 0.29, 0.87, 0.5, h);
    pushHandleDiamond(positions, colors, indices, control.x + 0.5, control.y + 0.5, control.x, control.y, 0.26, 0.98, 0.8, 0.08, h);
    pushHandleDiamond(positions, colors, indices, end.x + 0.5, end.y + 0.5, end.x, end.y, 0.24, 0.22, 0.82, 0.95, h);
  }

  return { positions, colors, indices, vertexCount: positions.length / 3 };
}

export class CurvePreview3D {
  public readonly group = new THREE.Group();
  private readonly mesh: THREE.Mesh;
  private readonly mat: THREE.MeshBasicMaterial;
  private lastPlan: CorridorDragPlan | null = null;
  private lastValid = true;
  private lastHalfW = 0.33;
  private hasGeo = false;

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
    this.group.add(this.mesh);
    scene.add(this.group);
  }

  public get active(): boolean {
    return this.hasGeo;
  }

  public set(
    plan: CorridorDragPlan | null,
    tiles: Tile[][],
    meshCache: TerrainMeshCache,
    valid: boolean,
    halfWidth = 0.33
  ): void {
    const normalized = plan && plan.mode === 'curve' ? plan : null;
    if (normalized === this.lastPlan && valid === this.lastValid && halfWidth === this.lastHalfW) return;
    this.lastPlan = normalized;
    this.lastValid = valid;
    this.lastHalfW = halfWidth;

    const bridgeKeys = new Set<string>();
    if (normalized) {
      for (const sp of normalized.bridgeSpans) {
        for (const c of sp.coords) bridgeKeys.add(`${c.x},${c.y}`);
      }
    }

    const sampler: CurvePreviewHeightSampler = (x, z, tx, ty) => {
      const t = tiles[ty]?.[tx];
      if (bridgeKeys.has(`${tx},${ty}`)) {
        return Math.max(BRIDGE_DECK_Y, terrainSurfaceHeightAt(meshCache, tiles, x, z) + ROAD_LIFT) + 0.04;
      }
      if (t && isOverlayRoadTile(t)) {
        return roadHeight(meshCache, tiles, t, x, z) + 0.025;
      }
      return Math.max(terrainSurfaceHeightAt(meshCache, tiles, x, z), surfaceRoadYAt(meshCache, tiles, x, z)) + TERRAIN_LIFT + 0.02;
    };

    const geo = buildCurvePreviewGeometry(normalized, sampler, { valid, halfWidth });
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
    this.group.visible = this.hasGeo;
  }

  public update(timeSec: number): void {
    if (!this.hasGeo) return;
    this.mat.opacity = 0.72 + 0.14 * (0.5 + 0.5 * Math.sin(timeSec * 4));
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
    this.group.removeFromParent();
  }
}
