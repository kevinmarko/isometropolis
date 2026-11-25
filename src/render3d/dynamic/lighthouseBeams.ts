/**
 * Rotating lighthouse beams: a pair of opposed light cones per lit Age II+ lighthouse, sweeping at night.
 *
 * Terrain blocks the light: every frame each cone is marched along its current heading and shortened where the
 * ground rises above the lantern (`clearLength`). A shortened cone is scaled uniformly, so it keeps its shape and
 * still fades to nothing exactly where it meets the hill.
 *
 * Batch geometry is baked once per chunk, so anything that moves every frame lives in the dynamic layer. One
 * InstancedMesh holds every beam (1 draw call). The cone fades from a bright apex to black at the rim; with
 * additive blending black adds nothing, so the beam fades out along its length without a custom shader.
 * Lantern positions come from `lighthouseBeacon()`, the same numbers the lighthouse model is built from.
 */
import * as THREE from 'three';
import type { WorldState } from '../../sim/engine.ts';
import { MAP_SIZE, type Tile } from '../../types.ts';
import { lighthouseBeacon, type LighthouseBeacon } from '../buildings/civicExpansion.ts';
import { hash01, tileBaseY } from '../coords3d.ts';

export const BEAM_CFG = {
  /** Lighthouses drawn at once (two cone instances each). */
  cap: 32,
  /** Cone length and rim radius, in tiles. */
  length: 2.6,
  radius: 0.2,
  /** Radians per second (one turn ~8 s). */
  spin: 0.8,
  /** Beams start to show at this night factor and are full strength by `fullNight`. */
  showNight: 0.2,
  fullNight: 0.6,
  maxOpacity: 0.55,
  /** Re-scan the map for lighthouses at most this often (seconds), and only when tiles changed. */
  rescanSec: 1,
  /** Terrain march step along each cone (tiles), and the shortest stub worth drawing. */
  marchStep: 0.12,
  minLength: 0.15,
};

/**
 * How far a beam travels from (x, y, z) along heading `yaw` (radians, 0 = +Z) before the ground rises to meet it,
 * capped at BEAM_CFG.length. Ground height is the base of the tile under each sample point.
 */
export function clearLength(tiles: Tile[][], x: number, y: number, z: number, yaw: number): number {
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  const step = BEAM_CFG.marchStep;
  // Start a little out from the lantern so the lighthouse's own tile never blocks it
  for (let s = 0.3; s <= BEAM_CFG.length; s += step) {
    const tx = Math.floor(x + dx * s), tz = Math.floor(z + dz * s);
    if (tx < 0 || tz < 0 || tx >= MAP_SIZE || tz >= MAP_SIZE) return s;
    if (tileBaseY(tiles[tz][tx]) >= y - 0.02) return s;
  }
  return BEAM_CFG.length;
}

function beamGeometry(): THREE.BufferGeometry {
  const seg = 12;
  const pos: number[] = [];
  const col: number[] = [];
  const apex = [1.0, 0.93, 0.72];
  // One cone along +Z; each lighthouse draws two instances, half a turn apart
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const L = BEAM_CFG.length;
    const r = BEAM_CFG.radius;
    pos.push(0, 0, 0, Math.cos(a0) * r, Math.sin(a0) * r * 0.6, L, Math.cos(a1) * r, Math.sin(a1) * r * 0.6, L);
    col.push(...apex, 0, 0, 0, 0, 0, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

export class LighthouseBeams {
  private readonly geo = beamGeometry();
  private readonly mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  private readonly mesh: THREE.InstancedMesh;
  private beacons: Array<LighthouseBeacon & { phase: number }> = [];
  private scannedVersion = -1;
  private scannedTiles: unknown = null;
  private lastScanSec = -Infinity;
  private readonly _m = new THREE.Matrix4();
  private readonly _p = new THREE.Vector3();
  private readonly _q = new THREE.Quaternion();
  private readonly _e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _s = new THREE.Vector3(1, 1, 1);
  /** Lighthouses with at least one cone drawn last frame, and the cone instances drawn (for tests). */
  public lastActive = 0;
  public lastCones = 0;

  constructor(parent: THREE.Group) {
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, BEAM_CFG.cap * 2);
    this.mesh.name = 'dynamic-lighthouse-beams';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 5;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  public invalidate(): void {
    this.scannedTiles = null;
  }

  /** Lighthouses whose beam should shine right now (exposed for tests). */
  public get beaconCount(): number {
    return this.beacons.length;
  }

  private rescan(state: WorldState): void {
    const out: typeof this.beacons = [];
    const tiles = state.tiles;
    for (let y = 0; y < MAP_SIZE && out.length < BEAM_CFG.cap; y++) {
      const row = tiles[y];
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = row[x];
        if (t.structure !== 'lighthouse') continue;
        const b = lighthouseBeacon(t, tiles, state.getCiv(t.ownerCivId)?.era);
        if (b) out.push({ ...b, phase: hash01(x, y, 97) * Math.PI * 2 });
        if (out.length >= BEAM_CFG.cap) break;
      }
    }
    this.beacons = out;
  }

  public update(state: WorldState, timeSec: number, nightFactor: number, tx: number, tz: number, cullR: number): void {
    const version = state.renderDirtyVersion ?? 0;
    if (
      this.scannedTiles !== state.tiles ||
      (version !== this.scannedVersion && timeSec - this.lastScanSec >= BEAM_CFG.rescanSec)
    ) {
      this.scannedTiles = state.tiles;
      this.scannedVersion = version;
      this.lastScanSec = timeSec;
      this.rescan(state);
    }

    let n = 0;
    let lit = 0;
    const k = (nightFactor - BEAM_CFG.showNight) / (BEAM_CFG.fullNight - BEAM_CFG.showNight);
    const strength = Math.max(0, Math.min(1, k));
    if (strength > 0 && cullR > 0) {
      const cull2 = (cullR + BEAM_CFG.length + 2) ** 2;
      for (const b of this.beacons) {
        if ((b.x - tx) ** 2 + (b.z - tz) ** 2 > cull2) continue;
        let drawn = false;
        for (const half of [0, Math.PI]) {
          const yaw = timeSec * BEAM_CFG.spin + b.phase + half;
          const len = clearLength(state.tiles, b.x, b.y, b.z, yaw);
          if (len < BEAM_CFG.minLength) continue;
          const k = len / BEAM_CFG.length;
          this._p.set(b.x, b.y, b.z);
          this._e.set(0, yaw, 0, 'YXZ');
          this._q.setFromEuler(this._e);
          this._s.set(k, k, k);
          this._m.compose(this._p, this._q, this._s);
          this.mesh.setMatrixAt(n++, this._m);
          drawn = true;
        }
        if (drawn) lit++;
      }
    }
    this.lastActive = lit;
    this.lastCones = n;
    this.mat.opacity = strength * BEAM_CFG.maxOpacity;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n > 0) this.mesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.mesh.dispose();
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }
}
