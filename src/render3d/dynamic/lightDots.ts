/**
 * LightDotPool: one InstancedMesh of small unlit glowing dots (brake lights, turn signals, headlights, strobes).
 * Each dot is a camera-facing round sprite (hard core + soft radial halo, see getLightDotMaterial), so night lights
 * never show a square halo. Per-instance HDR colour, `toneMapped: false`, zero per-frame allocations.
 */
import * as THREE from 'three';
import { getLightDotMaterial } from './materials.ts';

export const MAX_LIGHT_DOTS = 2048;

/**
 * Logical CSS pixel width for beacon minimum pixel sizing. Using the CSS viewport width rather than the
 * physical render-target width keeps `LIGHT_BEACON_CORE_PX` / `LIGHT_BEACON_HALO_PX` uniform in screen points
 * across 1× and 2× Retina compositors. Falls back to `rtWidth` or `drawingWidth` if `cssWidth` is unavailable.
 */
export function lightDotViewWidth(cssWidth: number, rtWidth: number | undefined, drawingWidth: number): number {
  if (Number.isFinite(cssWidth) && cssWidth > 0) return cssWidth;
  return rtWidth && Number.isFinite(rtWidth) && rtWidth > 0 ? rtWidth : drawingWidth;
}

export class LightDotPool {
  public readonly mesh: THREE.InstancedMesh;
  private readonly geometry: THREE.BufferGeometry;
  private readonly matArr: Float32Array;
  private readonly colArr: Float32Array;
  private n = 0;
  private readonly sizeScratch = new THREE.Vector2();

  constructor(parent: THREE.Object3D) {
    // [review-fix] Unit quad billboarded in the vertex shader; per-instance scale (matrix element 0) is the dot diameter.
    this.geometry = new THREE.PlaneGeometry(1, 1);
    this.mesh = new THREE.InstancedMesh(this.geometry, getLightDotMaterial(), MAX_LIGHT_DOTS);
    this.mesh.name = 'dynamic-light-dots';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_LIGHT_DOTS * 3), 3);
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.matArr = this.mesh.instanceMatrix.array as Float32Array;
    this.colArr = this.mesh.instanceColor.array as Float32Array;
    // Identity rotation once; add() only writes scale + translation.
    for (let i = 0; i < MAX_LIGHT_DOTS; i++) this.matArr[i * 16 + 15] = 1;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    // Pixel-size floor for beacons needs the logical CSS viewport width so 2× Retina stays the same point size.
    const mat = this.mesh.material as THREE.ShaderMaterial;
    this.mesh.onBeforeRender = (renderer: THREE.WebGLRenderer): void => {
      renderer.getSize(this.sizeScratch);
      let drawingW = 0;
      if (!(this.sizeScratch.x > 0)) {
        const rt = renderer.getRenderTarget();
        if (!rt) {
          renderer.getDrawingBufferSize(this.sizeScratch);
          drawingW = this.sizeScratch.x;
        }
        mat.uniforms.uViewW.value = lightDotViewWidth(0, rt?.width, drawingW);
      } else {
        mat.uniforms.uViewW.value = lightDotViewWidth(this.sizeScratch.x, undefined, 0);
      }
    };
    parent.add(this.mesh);
  }

  /** Number of dots submitted since the last reset(). */
  public get count(): number {
    return this.n;
  }

  public reset(): void {
    this.n = 0;
  }

  /** Append a dot at world (x, y, z) with HDR colour (r, g, b) and diameter `size`. Ignored once the cap is hit. */
  public add(x: number, y: number, z: number, r: number, g: number, b: number, size: number): void {
    const i = this.n;
    if (i >= MAX_LIGHT_DOTS) return;
    this.n = i + 1;
    const m = i * 16;
    this.matArr[m] = size;
    this.matArr[m + 5] = size;
    this.matArr[m + 10] = size;
    this.matArr[m + 12] = x;
    this.matArr[m + 13] = y;
    this.matArr[m + 14] = z;
    const c = i * 3;
    this.colArr[c] = r;
    this.colArr[c + 1] = g;
    this.colArr[c + 2] = b;
  }

  public commit(): void {
    const n = this.n;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n > 0) {
      this.mesh.instanceMatrix.clearUpdateRanges();
      this.mesh.instanceMatrix.addUpdateRange(0, n * 16);
      this.mesh.instanceMatrix.needsUpdate = true;
      const ic = this.mesh.instanceColor;
      if (ic) {
        ic.clearUpdateRanges();
        ic.addUpdateRange(0, n * 3);
        ic.needsUpdate = true;
      }
    }
  }

  public dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.geometry.dispose();
  }
}
