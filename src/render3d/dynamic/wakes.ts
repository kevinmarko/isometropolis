/**
 * WakePool: single InstancedMesh rendering V-shaped Kelvin wakes at WATER_Y + 0.005
 * behind moving ferries, cargo ships, and boats.
 */
import * as THREE from 'three';
import { WATER_Y } from '../coords3d.ts';
import { getWakeMaterial } from './materials.ts';

const MAX_WAKES = 128;

export class WakePool {
  public readonly mesh: THREE.InstancedMesh;
  private readonly geometry: THREE.BufferGeometry;
  private readonly intensityAttr: THREE.InstancedBufferAttribute;
  private readonly intensities = new Float32Array(MAX_WAKES);
  private count = 0;

  private readonly _mat = new THREE.Matrix4();
  private readonly _pos = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _scale = new THREE.Vector3();

  constructor(parent: THREE.Group) {
    // Subdivided quad on XZ plane: x in [-1, 1], z in [0, -1] (extending backward behind vessel)
    // uv.x in [-1, 1], uv.y in [0, 1] (0 at stern/bow, 1 at trailing wake tail)
    const g = new THREE.BufferGeometry();
    const positions = new Float32Array([
      -1, 0, 0,
      1, 0, 0,
      1, 0, -1,
      -1, 0, -1,
    ]);
    const uvs = new Float32Array([
      -1, 0,
      1, 0,
      1, 1,
      -1, 1,
    ]);
    const normals = new Float32Array([
      0, 1, 0,
      0, 1, 0,
      0, 1, 0,
      0, 1, 0,
    ]);
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.computeBoundingSphere();
    this.geometry = g;

    this.intensityAttr = new THREE.InstancedBufferAttribute(this.intensities, 1);
    this.intensityAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('aWakeIntensity', this.intensityAttr);

    this.mesh = new THREE.InstancedMesh(this.geometry, getWakeMaterial(), MAX_WAKES);
    this.mesh.name = 'dynamic-wakes';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  public reset(): void {
    this.count = 0;
  }

  public add(x: number, z: number, dx: number, dz: number, length: number, width: number, intensity = 1, y = WATER_Y): void {
    if (this.count >= MAX_WAKES) return;
    const idx = this.count++;
    const yaw = Math.atan2(dx, dz);
    this._pos.set(x, y + 0.005, z);
    this._euler.set(0, yaw, 0, 'YXZ');
    this._quat.setFromEuler(this._euler);
    this._scale.set(width * 0.6, 1, length * 2);
    this._mat.compose(this._pos, this._quat, this._scale);
    this.mesh.setMatrixAt(idx, this._mat);
    this.intensities[idx] = intensity;
  }

  public commit(): void {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    if (this.count > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.intensityAttr.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.mesh.dispose();
    this.geometry.dispose();
  }
}
