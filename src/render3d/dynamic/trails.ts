/**
 * NightTrailPool: pre-allocated dynamic curved ribbon BufferGeometry rendering golden-white /
 * amber / red light trails along splines and corners when nightFactor > 0.15 (1 draw call,
 * zero per-frame allocations).
 */
import * as THREE from 'three';
import { getNightTrailMaterial } from './materials.ts';

const MAX_TRAILS = 160;
const SEGS = 8; // 9 sample points per ribbon
const PTS_PER_TRAIL = SEGS + 1;
const MAX_INPUT_PTS = 32;
const VERTS_PER_TRAIL = PTS_PER_TRAIL * 2;
const INDICES_PER_TRAIL = SEGS * 6;

export class NightTrailPool {
  public readonly mesh: THREE.Mesh;
  public readonly geometry: THREE.BufferGeometry;
  private readonly posBuf: Float32Array;
  private readonly colBuf: Float32Array;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly colAttr: THREE.BufferAttribute;
  private readonly dedupPts = new Float32Array(MAX_INPUT_PTS * 3);
  private readonly cumLen = new Float32Array(MAX_INPUT_PTS);
  private trailCount = 0;

  constructor(parent: THREE.Group) {
    const totalVerts = MAX_TRAILS * VERTS_PER_TRAIL;
    const totalIndices = MAX_TRAILS * INDICES_PER_TRAIL;
    this.posBuf = new Float32Array(totalVerts * 3);
    this.colBuf = new Float32Array(totalVerts * 3);
    const indices = new Uint16Array(totalIndices);

    let iPtr = 0;
    for (let t = 0; t < MAX_TRAILS; t++) {
      const baseV = t * VERTS_PER_TRAIL;
      for (let s = 0; s < SEGS; s++) {
        const v0 = baseV + s * 2;
        const v1 = v0 + 1;
        const v2 = v0 + 2;
        const v3 = v0 + 3;
        indices[iPtr++] = v0;
        indices[iPtr++] = v1;
        indices[iPtr++] = v2;
        indices[iPtr++] = v1;
        indices[iPtr++] = v3;
        indices[iPtr++] = v2;
      }
    }

    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.posBuf, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(this.colBuf, 3);
    this.colAttr.setUsage(THREE.DynamicDrawUsage);

    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('color', this.colAttr);
    this.geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    this.geometry.setDrawRange(0, 0);

    this.mesh = new THREE.Mesh(this.geometry, getNightTrailMaterial());
    this.mesh.name = 'dynamic-night-trails';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  public reset(): void {
    this.trailCount = 0;
  }

  /**
   * Append a curved light ribbon from `pts` (flat `[x0, y0, z0, x1, y1, z1, ...]` where index 0
   * is the head/vehicle end and index `count-1` is the tail end).
   */
  public addFromPoints(pts: Float32Array, count: number, r: number, g: number, b: number, baseWidth = 0.034): void {
    if (this.trailCount >= MAX_TRAILS || count < 2) return;

    // Deduplicate consecutive near-identical points (e.g. clamped spline endpoints)
    // and compute cumulative horizontal arc length so resampling never emits 0-area triangles.
    const maxIn = Math.min(count, MAX_INPUT_PTS);
    let uniqueCount = 0;
    let totalLen = 0;
    let fallbackTx = 1;
    let fallbackTz = 0;

    for (let i = 0; i < maxIn; i++) {
      const px = pts[i * 3];
      const py = pts[i * 3 + 1];
      const pz = pts[i * 3 + 2];
      if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) continue;
      if (uniqueCount === 0) {
        this.dedupPts[0] = px;
        this.dedupPts[1] = py;
        this.dedupPts[2] = pz;
        this.cumLen[0] = 0;
        uniqueCount = 1;
      } else {
        const prevOff = (uniqueCount - 1) * 3;
        const dx = px - this.dedupPts[prevOff];
        const dz = pz - this.dedupPts[prevOff + 2];
        const d2 = dx * dx + dz * dz;
        if (d2 > 1e-10) {
          const segLen = Math.sqrt(d2);
          totalLen += segLen;
          fallbackTx = dx / segLen;
          fallbackTz = dz / segLen;
          const off = uniqueCount * 3;
          this.dedupPts[off] = px;
          this.dedupPts[off + 1] = py;
          this.dedupPts[off + 2] = pz;
          this.cumLen[uniqueCount] = totalLen;
          uniqueCount++;
        }
      }
    }
    if (uniqueCount < 2 || totalLen < 1e-3) return;

    const tIdx = this.trailCount++;
    const vBase = tIdx * VERTS_PER_TRAIL * 3;
    let segIdx = 0;

    for (let s = 0; s < PTS_PER_TRAIL; s++) {
      const u = s / SEGS; // 0 at head, 1 at tail
      const targetDist = u * totalLen;
      while (segIdx < uniqueCount - 2 && this.cumLen[segIdx + 1] < targetDist) {
        segIdx++;
      }
      const i0 = segIdx;
      const i1 = segIdx + 1;
      const d0 = this.cumLen[i0];
      const d1 = this.cumLen[i1];
      const segLen = d1 - d0;
      const frac = segLen > 1e-9 ? Math.min(1, Math.max(0, (targetDist - d0) / segLen)) : 0;

      const p0x = this.dedupPts[i0 * 3];
      const p0y = this.dedupPts[i0 * 3 + 1];
      const p0z = this.dedupPts[i0 * 3 + 2];
      const p1x = this.dedupPts[i1 * 3];
      const p1y = this.dedupPts[i1 * 3 + 1];
      const p1z = this.dedupPts[i1 * 3 + 2];

      const px = p0x + (p1x - p0x) * frac;
      const py = p0y + (p1y - p0y) * frac;
      const pz = p0z + (p1z - p0z) * frac;

      let tx = p1x - p0x;
      let tz = p1z - p0z;
      const len = Math.hypot(tx, tz);
      if (len > 1e-6) {
        tx /= len;
        tz /= len;
      } else {
        tx = fallbackTx;
        tz = fallbackTz;
      }
      const rx = -tz;
      const rz = tx;

      const hw = baseWidth * (1.0 - 0.85 * u) * 0.5;
      const fade = Math.pow(Math.max(0, 1.0 - u), 1.65);

      const off0 = vBase + s * 6;
      this.posBuf[off0] = px - rx * hw;
      this.posBuf[off0 + 1] = py;
      this.posBuf[off0 + 2] = pz - rz * hw;
      this.posBuf[off0 + 3] = px + rx * hw;
      this.posBuf[off0 + 4] = py;
      this.posBuf[off0 + 5] = pz + rz * hw;

      const cr = r * fade;
      const cg = g * fade;
      const cb = b * fade;
      this.colBuf[off0] = cr;
      this.colBuf[off0 + 1] = cg;
      this.colBuf[off0 + 2] = cb;
      this.colBuf[off0 + 3] = cr;
      this.colBuf[off0 + 4] = cg;
      this.colBuf[off0 + 5] = cb;
    }
  }

  public commit(nightFactor: number): void {
    const active = nightFactor > 0.15 && this.trailCount > 0;
    this.mesh.visible = active;
    const mat = this.mesh.material as THREE.MeshBasicMaterial;
    mat.opacity = active ? Math.min(1, Math.max(0, (nightFactor - 0.15) / 0.3)) : 1;
    if (active) {
      this.geometry.setDrawRange(0, this.trailCount * INDICES_PER_TRAIL);
      this.posAttr.needsUpdate = true;
      this.colAttr.needsUpdate = true;
    } else {
      this.geometry.setDrawRange(0, 0);
    }
  }

  public dispose(): void {
    this.geometry.dispose();
  }
}
