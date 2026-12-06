/**
 * 3D highlight for click-inspected buildings (ux-tooling): an always-visible pulsing wire box plus a faint
 * translucent shell around the building's footprint. The height is measured from the real chunk geometry (max
 * vertex Y inside the footprint), so towers get tall outlines and cottages short ones.
 */
import * as THREE from 'three';
import { Tile } from '../types.ts';
import { getMultiTileSize } from '../sim/constants.ts';

const NON_BUILDING = new Set<string>([
  'none',
  'road',
  'bridge',
  'drawbridge',
  'roundabout',
  'toll_booth',
  'gate',
  'rail_track',
  'rail_bridge',
  'canal',
  'pedestrian_street',
  'highway_ramp',
  'highway_interchange',
  'wall',
]);

/** True for tiles that should open the building info card. */
export function isInspectableBuilding(t: Tile | undefined | null): boolean {
  return !!t && !NON_BUILDING.has(t.structure) && !t.isTunnel;
}

export interface Footprint {
  x: number;
  z: number;
  w: number;
  d: number;
}

/** Footprint (tile units) of the building covering tile `t` at (tx,ty). */
export function footprintOf(t: Tile, tx: number, ty: number): Footprint {
  const o = t.multiTileOrigin;
  const size = getMultiTileSize(t);
  return o ? { x: o.x, z: o.y, w: size.w, d: size.h } : { x: tx, z: ty, w: 1, d: 1 };
}

/** Highest geometry (world Y) inside the footprint, from merged chunk meshes; skips trees, dynamics and overlays. */
export function measureTopY(root: THREE.Object3D, fp: Footprint, maxY = 8): { top: number; base: number } {
  let top = -Infinity;
  let base = Infinity;
  const x0 = fp.x - 0.01;
  const x1 = fp.x + fp.w + 0.01;
  const z0 = fp.z - 0.01;
  const z1 = fp.z + fp.d + 0.01;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh) return;
    if (m.userData.lod !== undefined || m.name.startsWith('overlay-') || m.name.startsWith('dynamic')) return;
    const geo = m.geometry as THREE.BufferGeometry | undefined;
    const pos = geo?.getAttribute('position');
    if (!geo || !pos || pos.count < 3) return;
    if (!geo.boundingBox) geo.computeBoundingBox();
    const bb = geo.boundingBox!;
    if (bb.max.x < x0 || bb.min.x > x1 || bb.max.z < z0 || bb.min.z > z1) return;
    // Scan the raw typed array (no per-vertex accessor calls); interleaved attributes use their shared buffer.
    const ia = (pos as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (pos as THREE.InterleavedBufferAttribute) : null;
    const arr = (ia ? ia.data.array : (pos as THREE.BufferAttribute).array) as ArrayLike<number>;
    const stride = ia ? ia.data.stride : (pos as THREE.BufferAttribute).itemSize;
    const off = ia ? ia.offset : 0;
    const n = pos.count;
    if ((pos as THREE.BufferAttribute).normalized || !ArrayBuffer.isView(arr)) {
      // normalized integer positions need the accessor's denormalisation; rare, keep the exact path
      for (let i = 0; i < n; i++) {
        const x = pos.getX(i);
        if (x < x0 || x > x1) continue;
        const z = pos.getZ(i);
        if (z < z0 || z > z1) continue;
        const y = pos.getY(i);
        if (y > maxY) continue;
        if (y > top) top = y;
        if (y < base) base = y;
      }
    } else {
      for (let i = 0, j = off; i < n; i++, j += stride) {
        const x = arr[j];
        if (x < x0 || x > x1) continue;
        const z = arr[j + 2];
        if (z < z0 || z > z1) continue;
        const y = arr[j + 1];
        if (y > maxY) continue;
        if (y > top) top = y;
        if (y < base) base = y;
      }
    }
  });
  if (!Number.isFinite(top)) return { top: 0.4, base: 0 };
  return { top, base: Number.isFinite(base) ? base : 0 };
}

export class BuildingHighlight {
  public readonly group = new THREE.Group();
  private readonly lines: THREE.LineSegments;
  private readonly shell: THREE.Mesh;
  private readonly lineMat: THREE.LineBasicMaterial;
  private readonly shellMat: THREE.MeshBasicMaterial;
  private t0 = 0;
  /** World-space centre-top of the current highlight (for anchoring the HTML card). */
  public readonly anchor = new THREE.Vector3();
  public visible = false;

  constructor(scene: THREE.Scene) {
    this.group.name = 'building-highlight';
    this.group.visible = false;
    const unit = new THREE.BoxGeometry(1, 1, 1);
    unit.translate(0, 0.5, 0);
    this.lineMat = new THREE.LineBasicMaterial({ color: 0xffc94a, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false });
    this.lines = new THREE.LineSegments(new THREE.EdgesGeometry(unit), this.lineMat);
    this.lines.renderOrder = 60;
    this.shellMat = new THREE.MeshBasicMaterial({ color: 0xffc94a, transparent: true, opacity: 0.12, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide });
    this.shell = new THREE.Mesh(unit, this.shellMat);
    this.shell.renderOrder = 55;
    this.lines.frustumCulled = false;
    this.shell.frustumCulled = false;
    this.group.add(this.shell, this.lines);
    scene.add(this.group);
  }

  public show(root: THREE.Object3D, fp: Footprint): void {
    const { top, base } = measureTopY(root, fp);
    const pad = 0.04;
    const h = Math.max(0.2, top - base + 0.08);
    this.group.position.set(fp.x + fp.w / 2, base - 0.01, fp.z + fp.d / 2);
    this.group.scale.set(fp.w + pad * 2, h, fp.d + pad * 2);
    this.anchor.set(fp.x + fp.w / 2, base + h, fp.z + fp.d / 2);
    this.group.visible = true;
    this.visible = true;
    this.t0 = performance.now();
  }

  public hide(): void {
    this.group.visible = false;
    this.visible = false;
  }

  public update(nowMs: number): void {
    if (!this.visible) return;
    const pulse = 0.5 + 0.5 * Math.sin((nowMs - this.t0) / 260);
    this.lineMat.opacity = 0.65 + 0.35 * pulse;
    this.shellMat.opacity = 0.07 + 0.08 * pulse;
  }

  public dispose(): void {
    this.lines.geometry.dispose();
    this.shell.geometry.dispose();
    this.lineMat.dispose();
    this.shellMat.dispose();
    this.group.removeFromParent();
  }
}
