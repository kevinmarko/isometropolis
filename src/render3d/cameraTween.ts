/**
 * Smooth 90 degree camera rotation.
 *
 * `cam.rotation` still flips instantly (so state, picking maths and the 2D overlays stay exact). The
 * renderer is then given a decaying `viewYaw` that swings the camera about the look target from the OLD
 * heading to the NEW one, so the picture turns smoothly while the logic is already at the final heading.
 * Picking is suspended while the tween is active (see `RotationTween.active`).
 */
import * as THREE from 'three';
import { towardCameraDir } from './isoCamera.ts';

export const ROTATION_TWEEN_MS = 300;

const _Y = new THREE.Vector3(0, 1, 0);
const _rel = new THREE.Vector3();

/** Shortest signed yaw (radians, about +Y) that turns the camera from heading `to` back to heading `from`. */
export function yawDeltaForRotation(from: number, to: number): number {
  const [fx, fz] = towardCameraDir(((from % 4) + 4) % 4);
  const [tx, tz] = towardCameraDir(((to % 4) + 4) % 4);
  // applyAxisAngle(+Y, th) changes atan2(z, x) by -th, so th = angle(to) - angle(from).
  let th = Math.atan2(tz, tx) - Math.atan2(fz, fx);
  while (th > Math.PI) th -= Math.PI * 2;
  while (th <= -Math.PI) th += Math.PI * 2;
  return th;
}

export function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

export class RotationTween {
  private yaw0 = 0;
  private startMs = 0;
  private durMs = ROTATION_TWEEN_MS;

  /** Begin (or retarget) a tween for a rotation step from `from` to `to`. Continues smoothly from any tween in flight. */
  public start(from: number, to: number, nowMs: number, durMs = ROTATION_TWEEN_MS): void {
    const cur = this.yawAt(nowMs);
    this.yaw0 = cur + yawDeltaForRotation(from, to);
    this.startMs = nowMs;
    this.durMs = durMs;
  }

  /** Remaining yaw offset (radians) to apply to the camera at `nowMs`; 0 when idle. */
  public yawAt(nowMs: number): number {
    if (this.yaw0 === 0) return 0;
    const t = (nowMs - this.startMs) / this.durMs;
    if (t >= 1) {
      this.yaw0 = 0;
      return 0;
    }
    return this.yaw0 * (1 - easeInOutCubic(t));
  }

  public active(nowMs: number): boolean {
    return this.yawAt(nowMs) !== 0;
  }

  public cancel(): void {
    this.yaw0 = 0;
  }
}

/** Swings an already-synced camera about the vertical axis through `target`, then re-aims it. */
export function applyViewYaw(camera: THREE.OrthographicCamera, target: THREE.Vector3, yaw: number): void {
  if (!yaw) return;
  _rel.copy(camera.position).sub(target).applyAxisAngle(_Y, yaw);
  camera.position.copy(target).add(_rel);
  camera.lookAt(target);
  camera.updateMatrixWorld();
}
