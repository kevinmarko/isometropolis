/**
 * 3D Disaster Track & Emergency Shelter Muster Overlay.
 *
 * Pure geometry builder (`buildDisasterTrackGeometry`) + `DisasterTrackOverlay3D` scene layer:
 * - Pulsing amber (warning) or crimson (impact) concentric hazard ring centered on `activeDisaster.center`
 *   plus a directional approach ribbon with chevron arrowhead for tornado, hurricane, and tsunami events.
 * - Emerald-cyan muster rings around operational Emergency Shelters during an active Evacuation Order
 *   (or while a disaster warning/impact is active).
 * - Depth-tested, polygonOffset-lifted, hidden in Photo Mode, zero triangles when idle.
 */
import * as THREE from 'three';
import type { Coord, TelegraphedDisaster, Tile } from '../types.ts';
import type { TerrainMeshCache } from '../render/terrainMesh.ts';
import { terrainSurfaceHeightAt } from './terrainField.ts';
import { TERRAIN_LIFT, isOverlayRoadTile, roadHeight } from './overlays3d.ts';

export type DisasterTrackSampler = (x: number, z: number, tx: number, ty: number) => number;

export interface DisasterTrackInput {
  activeDisaster?: TelegraphedDisaster | null;
  evacuationActive: boolean;
  shelters: readonly Coord[];
}

export interface DisasterTrackGeometry {
  alertPositions: number[];
  alertIndices: number[];
  shelterPositions: number[];
  shelterIndices: number[];
  alertCount: number;
  shelterCount: number;
}

const DISASTER_RING_RADIUS: Record<string, number> = {
  tornado: 3.1,
  hurricane: 5.4,
  tsunami: 4.8,
  earthquake: 4.4,
  blizzard: 5.2,
  heatwave: 4.8,
};

function appendRing(
  pos: number[],
  idx: number[],
  cx: number,
  cz: number,
  innerR: number,
  outerR: number,
  segs: number,
  sampler: DisasterTrackSampler,
  yLift = 0.14
): void {
  const base = pos.length / 3;
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const x0 = cx + ca * innerR;
    const z0 = cz + sa * innerR;
    const x1 = cx + ca * outerR;
    const z1 = cz + sa * outerR;
    const y0 = sampler(x0, z0, Math.floor(x0), Math.floor(z0)) + yLift;
    const y1 = sampler(x1, z1, Math.floor(x1), Math.floor(z1)) + yLift;
    pos.push(x0, y0, z0, x1, y1, z1);
  }
  for (let i = 0; i < segs; i++) {
    const a = base + i * 2;
    idx.push(a, a + 2, a + 3, a, a + 3, a + 1);
  }
}

function appendTrackArrow(
  pos: number[],
  idx: number[],
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  halfW: number,
  sampler: DisasterTrackSampler
): void {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const len = Math.hypot(dx, dz);
  if (len < 0.5) return;
  const ux = dx / len;
  const uz = dz / len;
  const nx = -uz;
  const nz = ux;
  const segs = 24;
  const tipT = 0.96;
  const tailT = 0.76;
  const yFrom = sampler(fromX, fromZ, Math.floor(fromX), Math.floor(fromZ)) + 0.24;
  const yTo = sampler(toX, toZ, Math.floor(toX), Math.floor(toZ)) + 0.24;
  const evalY = (t: number): number => {
    const cx = fromX + dx * t;
    const cz = fromZ + dz * t;
    const ground = sampler(cx, cz, Math.floor(cx), Math.floor(cz)) + 0.24;
    const env = yFrom + (yTo - yFrom) * t;
    return Math.max(ground, env) + Math.sin(t * Math.PI) * Math.min(1.25, 0.45 + len * 0.08);
  };
  const base = pos.length / 3;
  // Stop shaft ribbon at `tailT` so nothing pokes past the arrowhead tip!
  for (let i = 0; i <= segs; i++) {
    const t = (i / segs) * tailT;
    const cx = fromX + dx * t;
    const cz = fromZ + dz * t;
    const y = evalY(t);
    pos.push(cx - nx * halfW, y, cz - nz * halfW, cx + nx * halfW, y, cz + nz * halfW);
  }
  for (let i = 0; i < segs; i++) {
    const a = base + i * 2;
    idx.push(a, a + 2, a + 3, a, a + 3, a + 1);
  }
  const tipX = fromX + dx * tipT;
  const tipZ = fromZ + dz * tipT;
  const tipY = evalY(tipT) + 0.02;
  const tailX = fromX + dx * tailT;
  const tailZ = fromZ + dz * tailT;
  const tailY = evalY(tailT);
  const aw = halfW * 2.5;
  const hb = pos.length / 3;
  pos.push(
    tipX, tipY, tipZ,
    tailX - nx * aw, tailY, tailZ - nz * aw,
    tailX + nx * aw, tailY, tailZ + nz * aw
  );
  idx.push(hb, hb + 1, hb + 2);
}

/** Pure geometry builder (no three.js allocation) for unit testing and mesh upload. */
export function buildDisasterTrackGeometry(
  input: DisasterTrackInput,
  sampler: DisasterTrackSampler
): DisasterTrackGeometry {
  const alertPositions: number[] = [];
  const alertIndices: number[] = [];
  const shelterPositions: number[] = [];
  const shelterIndices: number[] = [];
  let alertCount = 0;
  let shelterCount = 0;

  const dis = input.activeDisaster;
  const showAlert = Boolean(dis && (dis.stage === 'warning' || dis.stage === 'impact'));
  if (showAlert && dis) {
    const cx = dis.center.x + 0.5;
    const cz = dis.center.y + 0.5;
    const r = DISASTER_RING_RADIUS[dis.kind] ?? 4.2;
    appendRing(alertPositions, alertIndices, cx, cz, r - 0.24, r, 36, sampler, 0.16);
    appendRing(alertPositions, alertIndices, cx, cz, r * 0.52 - 0.14, r * 0.52, 28, sampler, 0.14);
    if (dis.kind === 'tornado' || dis.kind === 'hurricane' || dis.kind === 'tsunami') {
      const ang = dis.kind === 'tsunami' ? -Math.PI * 0.25 : dis.kind === 'tornado' ? Math.PI * 0.85 : Math.PI * 0.65;
      const dist = r + 5.8;
      appendTrackArrow(
        alertPositions,
        alertIndices,
        cx + Math.cos(ang) * dist,
        cz + Math.sin(ang) * dist,
        cx + Math.cos(ang) * (r * 0.62),
        cz + Math.sin(ang) * (r * 0.62),
        0.20,
        sampler
      );
    }
    alertCount = 1;
  }

  if (input.evacuationActive || showAlert) {
    for (let i = 0; i < input.shelters.length; i++) {
      const sh = input.shelters[i];
      const cx = sh.x + 0.5;
      const cz = sh.y + 0.5;
      // Single crisp muster ring clearing the 2×2 bunker diagonal corners (~1.33u) cleanly
      appendRing(shelterPositions, shelterIndices, cx, cz, 1.36, 1.54, 28, sampler, 0.22);
      shelterCount++;
    }
  }

  return { alertPositions, alertIndices, shelterPositions, shelterIndices, alertCount, shelterCount };
}

export class DisasterTrackOverlay3D {
  readonly group = new THREE.Group();
  private readonly alertMesh: THREE.Mesh;
  private readonly alertMat: THREE.MeshBasicMaterial;
  private readonly shelterMesh: THREE.Mesh;
  private readonly shelterMat: THREE.MeshBasicMaterial;
  private lastKey = '';
  private hasGeometry = false;
  private isImpact = false;

  constructor(scene: THREE.Scene) {
    this.group.name = 'disasterTrack3d';
    this.group.visible = false;
    this.alertMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -3,
    });
    this.shelterMat = new THREE.MeshBasicMaterial({
      color: 0x2dd4bf,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -3,
    });
    this.alertMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.alertMat);
    this.alertMesh.frustumCulled = false;
    this.alertMesh.renderOrder = 35;
    this.shelterMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.shelterMat);
    this.shelterMesh.frustumCulled = false;
    this.shelterMesh.renderOrder = 34;
    this.group.add(this.alertMesh, this.shelterMesh);
    scene.add(this.group);
  }

  get active(): boolean {
    return this.hasGeometry;
  }

  set(input: DisasterTrackInput, tiles: Tile[][], mesh: TerrainMeshCache | null): void {
    const dis = input.activeDisaster;
    const showAlert = Boolean(dis && (dis.stage === 'warning' || dis.stage === 'impact'));
    const showShelters = (input.evacuationActive || showAlert) && input.shelters.length > 0;
    if (!mesh || (!showAlert && !showShelters)) {
      if (this.hasGeometry) {
        this.hasGeometry = false;
        this.lastKey = '';
        this.alertMesh.visible = false;
        this.shelterMesh.visible = false;
      }
      return;
    }
    const nextKey = [
      dis ? `${dis.id}:${dis.stage}:${dis.center.x},${dis.center.y}` : 'none',
      input.evacuationActive ? '1' : '0',
      input.shelters.map((s) => `${s.x},${s.y}`).join(';'),
    ].join('|');
    if (this.lastKey === nextKey) return;
    this.lastKey = nextKey;
    this.isImpact = dis?.stage === 'impact';
    this.alertMat.color.setHex(this.isImpact ? 0xef4444 : 0xf59e0b);

    const sampler: DisasterTrackSampler = (x, z, tx, ty) => {
      const t = tiles[ty]?.[tx];
      if (t && isOverlayRoadTile(t)) return roadHeight(mesh, tiles, t, x, z) + 0.06;
      return terrainSurfaceHeightAt(mesh, tiles, x, z) + TERRAIN_LIFT;
    };
    const built = buildDisasterTrackGeometry(input, sampler);

    this.alertMesh.geometry.dispose();
    const ag = new THREE.BufferGeometry();
    if (built.alertIndices.length > 0) {
      ag.setAttribute('position', new THREE.Float32BufferAttribute(built.alertPositions, 3));
      ag.setIndex(built.alertIndices);
      ag.computeBoundingSphere();
      this.alertMesh.geometry = ag;
      this.alertMesh.visible = true;
    } else {
      this.alertMesh.geometry = ag;
      this.alertMesh.visible = false;
    }

    this.shelterMesh.geometry.dispose();
    const sg = new THREE.BufferGeometry();
    if (built.shelterIndices.length > 0) {
      sg.setAttribute('position', new THREE.Float32BufferAttribute(built.shelterPositions, 3));
      sg.setIndex(built.shelterIndices);
      sg.computeBoundingSphere();
      this.shelterMesh.geometry = sg;
      this.shelterMesh.visible = true;
    } else {
      this.shelterMesh.geometry = sg;
      this.shelterMesh.visible = false;
    }
    this.hasGeometry = built.alertCount > 0 || built.shelterCount > 0;
  }

  update(timeSec: number): void {
    if (!this.hasGeometry) return;
    const freq = this.isImpact ? 4.8 : 2.6;
    this.alertMat.opacity = 0.56 + 0.28 * Math.sin(timeSec * freq);
    this.shelterMat.opacity = 0.62 + 0.22 * Math.sin(timeSec * 2.2 + 1.1);
  }

  dispose(): void {
    this.alertMesh.geometry.dispose();
    this.alertMat.dispose();
    this.shelterMesh.geometry.dispose();
    this.shelterMat.dispose();
    this.group.removeFromParent();
  }
}
