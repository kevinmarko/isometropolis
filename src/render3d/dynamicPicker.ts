/**
 * Click-picking and tracking for the procedural cars / pedestrians (ux-tooling).
 *
 * The dynamic layer has no persistent agent objects: each frame it re-emits instances into InstancedMesh pools
 * named `dynamic-<archetype>`. So a click is resolved in screen space against the live instance matrices, and a
 * "followed" vehicle is tracked frame to frame as the nearest instance of the same pool to its last position.
 */
import * as THREE from 'three';
import { ARCHETYPE_IDS } from './dynamic/types.ts';

export interface DynamicHit {
  /** Archetype id, e.g. 'sedan', 'pedestrian'. */
  kind: string;
  x: number;
  y: number;
  z: number;
  /** Screen-space distance from the click in CSS px. */
  distPx: number;
}

/**
 * Only the agent archetype pools are clickable. Other `dynamic-*` instanced meshes (boat wakes, night light trails,
 * gull flocks, sailboats/kayaks) are ambient effects with no stable identity to follow.
 */
const AGENT_POOLS = new Set<string>(ARCHETYPE_IDS.map((id) => `dynamic-${id}`));

export function isPickablePool(name: string): boolean {
  return AGENT_POOLS.has(name);
}

const PED_KINDS = new Set(['pedestrian', 'commuter', 'worker', 'scholar', 'priest', 'soldier', 'archer']);
const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
/** Separate scratch for projection: worldToScreen is called with `_p` as its argument (aliasing bug otherwise). */
const _proj = new THREE.Vector3();

export function isPedestrianKind(kind: string): boolean {
  return PED_KINDS.has(kind) || /^(mage|paladin|ranger|cavalry|trader|sapper)/.test(kind);
}

function poolsOf(root: THREE.Object3D): THREE.InstancedMesh[] {
  const out: THREE.InstancedMesh[] = [];
  root.traverse((o) => {
    const im = o as THREE.InstancedMesh;
    if (im.isInstancedMesh && isPickablePool(im.name) && im.visible && im.count > 0) out.push(im);
  });
  return out;
}

/** Pool name -> archetype id. */
export function kindOfPool(poolName: string): string {
  return poolName.replace(/^dynamic-/, '');
}

/** Project a world point to CSS-pixel screen coordinates for an orthographic/perspective camera. */
export function worldToScreen(camera: THREE.Camera, p: THREE.Vector3, vw: number, vh: number): { x: number; y: number } {
  _proj.copy(p).project(camera);
  return { x: (_proj.x * 0.5 + 0.5) * vw, y: (-_proj.y * 0.5 + 0.5) * vh };
}

/**
 * Nearest car/pedestrian to a click. `maxPx` is the pick radius (pedestrians are a few px tall, so it is generous;
 * vehicles win ties by being weighted down slightly so a car beats a walker standing next to it).
 */
export function pickDynamicAt(
  root: THREE.Object3D,
  camera: THREE.Camera,
  sx: number,
  sy: number,
  vw: number,
  vh: number,
  maxPx = 16
): DynamicHit | null {
  let best: DynamicHit | null = null;
  let bestScore = Infinity;
  for (const pool of poolsOf(root)) {
    const kind = kindOfPool(pool.name);
    const ped = isPedestrianKind(kind);
    for (let i = 0; i < pool.count; i++) {
      pool.getMatrixAt(i, _m);
      _p.setFromMatrixPosition(_m);
      // lift to roughly the middle of the body so the click lands on it, not its shadow
      const lift = ped ? 0.05 : 0.04;
      _p.y += lift;
      const s = worldToScreen(camera, _p, vw, vh);
      const d = Math.hypot(s.x - sx, s.y - sy);
      if (d > maxPx) continue;
      const score = d * (ped ? 1.0 : 0.8);
      if (score < bestScore) {
        bestScore = score;
        best = { kind, x: _p.x, y: _p.y - lift, z: _p.z, distPx: d };
      }
    }
  }
  return best;
}

/**
 * Re-find a followed instance: nearest of the same kind within `radius` world units of its last position.
 * Returns null when it has vanished (despawned or culled).
 */
export function trackDynamic(
  root: THREE.Object3D,
  kind: string,
  lastX: number,
  lastZ: number,
  radius = 1.4
): { x: number; y: number; z: number } | null {
  let best: { x: number; y: number; z: number } | null = null;
  let bestD = radius;
  for (const pool of poolsOf(root)) {
    if (kindOfPool(pool.name) !== kind) continue;
    for (let i = 0; i < pool.count; i++) {
      pool.getMatrixAt(i, _m);
      _p.setFromMatrixPosition(_m);
      const d = Math.hypot(_p.x - lastX, _p.z - lastZ);
      if (d < bestD) {
        bestD = d;
        best = { x: _p.x, y: _p.y, z: _p.z };
      }
    }
  }
  return best;
}

export function prettyKind(kind: string): string {
  return kind.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
