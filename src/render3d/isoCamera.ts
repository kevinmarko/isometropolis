/**
 * Orthographic camera that reproduces the legacy 2:1 isometric screen projection exactly,
 * so `tileToScreenElevated` / `screenToTileElevated` stay valid for the 3D view.
 */
import * as THREE from 'three';
import { CameraState, MAP_SIZE } from '../types.ts';
import { getCameraRotation } from '../render/isoMath.ts';
import { PX_PER_UNIT } from './coords3d.ts';

const PITCH = Math.PI / 6; // 30° → exact 2:1 dimetric
const DIST = 400;

/** Ground direction (dX, dZ) pointing from the look target toward the camera, per rotation. */
export function towardCameraDir(rot: number): [number, number] {
  if (rot === 1) return [1, -1];
  if (rot === 2) return [-1, -1];
  if (rot === 3) return [-1, 1];
  return [1, 1];
}

/** Converts continuous rotated view-grid coords (rx, ry) to world (X, Z). */
export function viewGridToWorld(rx: number, ry: number, rot: number): [number, number] {
  const M = MAP_SIZE;
  if (rot === 1) return [ry, M - rx];
  if (rot === 2) return [M - rx, M - ry];
  if (rot === 3) return [M - ry, rx];
  return [rx, ry];
}

/** Converts world (X, Z) to continuous rotated view-grid coords. */
export function worldToViewGrid(x: number, z: number, rot: number): [number, number] {
  const M = MAP_SIZE;
  if (rot === 1) return [M - z, x];
  if (rot === 2) return [M - x, M - z];
  if (rot === 3) return [z, M - x];
  return [x, z];
}

/** World point on the Y=0 plane that projects to the viewport centre. */
export function cameraLookTarget(cam: CameraState): THREE.Vector3 {
  const rot = getCameraRotation(cam);
  const a = cam.x / 24;
  const b = cam.y / 12;
  const rx = (a + b) / 2;
  const ry = (b - a) / 2;
  const [x, z] = viewGridToWorld(rx, ry, rot);
  return new THREE.Vector3(x, 0, z);
}

export function syncIsoCamera(camera: THREE.OrthographicCamera, cam: CameraState, vw: number, vh: number): THREE.Vector3 {
  const rot = getCameraRotation(cam);
  const target = cameraLookTarget(cam);
  const [dx, dz] = towardCameraDir(rot);
  const horiz = Math.cos(PITCH) * DIST;
  const inv = 1 / Math.SQRT2;
  camera.position.set(target.x + dx * inv * horiz, target.y + Math.sin(PITCH) * DIST, target.z + dz * inv * horiz);
  camera.up.set(0, 1, 0);
  camera.lookAt(target);
  const scale = cam.zoom * PX_PER_UNIT;
  camera.left = -vw / 2 / scale;
  camera.right = vw / 2 / scale;
  camera.top = vh / 2 / scale;
  camera.bottom = -vh / 2 / scale;
  camera.near = 1;
  camera.far = DIST * 2 + 200;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return target;
}
