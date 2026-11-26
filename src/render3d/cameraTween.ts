/**
 * Smooth 90 degree camera rotation (ux-tooling).
 *
 * `cam.rotation` still flips instantly, so the simulation state, the 2D overlays and the legacy screen->tile maths
 * all live at the FINAL heading. The renderer is then given a decaying visual offset that starts at the OLD view
 * and eases to zero:
 *   - `yaw`: swing about the vertical axis through the (final) look target, from the old heading to the new one;
 *   - `offset`: world-space shift of the look target. `rotateCameraBy` re-centres on the tile under the screen
 *     centre and corrects for its elevation, so the new look target is not exactly the old one. Without this the
 *     picture would jump by up to a tile (more on hills) on the first frame of the turn.
 *
 * Picking during the tween goes through `pickGroundAtScreen` with the same visual camera (`tweenedCamera`), so a
 * click always lands on the tile that is drawn under the cursor, mid-swing included.
 */
import * as THREE from 'three';
import type { CameraState } from '../types.ts';
import { syncIsoCamera, towardCameraDir } from './isoCamera.ts';

export const ROTATION_TWEEN_MS = 300;

const _Y = new THREE.Vector3(0, 1, 0);
const _rel = new THREE.Vector3();
const _look = new THREE.Vector3();

export interface GroundOffset {
  x: number;
  z: number;
}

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

/** Fewest 90 degree steps (-1, 0, 1 or 2) that turn heading `from` into heading `to`. */
export function shortestRotationSteps(from: number, to: number): -1 | 0 | 1 | 2 {
  const d = ((((to - from) % 4) + 4) % 4) as 0 | 1 | 2 | 3;
  return d === 3 ? -1 : d;
}

export function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

export class RotationTween {
  private yaw0 = 0;
  private offX0 = 0;
  private offZ0 = 0;
  private startMs = 0;
  private durMs = ROTATION_TWEEN_MS;
  private running = false;

  /**
   * Begin (or retarget) a tween for a rotation step from heading `from` to heading `to`.
   * `fromTarget` / `toTarget` are the logical look targets (`cameraLookTarget`) before and after the step; pass
   * them so the pan is animated too. Retargeting mid-flight is seamless: the visual camera at `nowMs` is the same
   * before and after the call.
   */
  public start(
    from: number,
    to: number,
    nowMs: number,
    durMs = ROTATION_TWEEN_MS,
    fromTarget?: GroundOffset,
    toTarget?: GroundOffset
  ): void {
    const yawCur = this.yawAt(nowMs);
    const off = this.offsetAt(nowMs);
    this.yaw0 = yawCur + yawDeltaForRotation(from, to);
    if (fromTarget && toTarget) {
      // visual look point before = fromTarget + off; after = toTarget + off0  =>  off0 = fromTarget + off - toTarget
      this.offX0 = fromTarget.x + off.x - toTarget.x;
      this.offZ0 = fromTarget.z + off.z - toTarget.z;
    } else {
      this.offX0 = off.x;
      this.offZ0 = off.z;
    }
    this.startMs = nowMs;
    this.durMs = Math.max(1, durMs);
    this.running = this.yaw0 !== 0 || this.offX0 !== 0 || this.offZ0 !== 0;
  }

  /** Remaining fraction (1 at the start, 0 when done) of the visual offset at `nowMs`. */
  private remaining(nowMs: number): number {
    if (!this.running) return 0;
    const t = (nowMs - this.startMs) / this.durMs;
    if (t >= 1) {
      this.running = false;
      return 0;
    }
    return 1 - easeInOutCubic(t);
  }

  /** Remaining yaw offset (radians) to apply to the camera at `nowMs`; 0 when idle. */
  public yawAt(nowMs: number): number {
    const k = this.remaining(nowMs);
    return k > 0 ? this.yaw0 * k : 0;
  }

  /** Remaining look-target offset (world units) at `nowMs`; zero when idle. */
  public offsetAt(nowMs: number): GroundOffset {
    const k = this.remaining(nowMs);
    return k > 0 ? { x: this.offX0 * k, z: this.offZ0 * k } : { x: 0, z: 0 };
  }

  public active(nowMs: number): boolean {
    return this.remaining(nowMs) > 0;
  }

  /**
   * performance.now() of the frame currently on screen (see `markDrawn`). Pointer events arrive between frames, and
   * at the swing's fastest point the view turns ~15 degrees per 60 fps frame, so picking must rebuild the camera
   * at this time, not at the event's: one frame of skew moved clicks up to ~5 tiles at the screen corners.
   * Before the first marked frame (or after a `start` that no frame has drawn yet) the pick sees the old heading,
   * which is exactly what the screen still shows.
   */
  public drawnMs = -Infinity;

  /** Record the tween time used to render the frame now on screen. Call once per rendered 3D frame. */
  public markDrawn(nowMs: number): void {
    this.drawnMs = nowMs;
  }

  public cancel(): void {
    this.running = false;
    this.yaw0 = 0;
    this.offX0 = 0;
    this.offZ0 = 0;
  }
}

/**
 * Swings an already-synced camera about the vertical axis through `target`, then shifts it (and its aim) by
 * `offset`. `target` is not modified.
 */
export function applyViewYaw(camera: THREE.OrthographicCamera, target: THREE.Vector3, yaw: number, offset?: GroundOffset): void {
  const ox = offset?.x ?? 0;
  const oz = offset?.z ?? 0;
  if (!yaw && !ox && !oz) return;
  _rel.copy(camera.position).sub(target).applyAxisAngle(_Y, yaw);
  _look.set(target.x + ox, target.y, target.z + oz);
  camera.position.copy(_look).add(_rel);
  camera.lookAt(_look);
  camera.updateMatrixWorld();
}

/** Fill `out` with the camera the renderer draws for `cam` with the given tween state. */
export function tweenedCamera(
  out: THREE.OrthographicCamera,
  cam: CameraState,
  vw: number,
  vh: number,
  yaw: number,
  offset?: GroundOffset
): THREE.OrthographicCamera {
  const target = syncIsoCamera(out, cam, vw, vh);
  applyViewYaw(out, target, yaw, offset);
  return out;
}

const _ray = new THREE.Raycaster();
/** Smallest accepted march step (tiles): finer than this only costs samples. */
export const MIN_PICK_STEP = 0.005;
const _ndc = new THREE.Vector2();

export interface GroundPickOptions {
  /**
   * Highest surface the ray can hit (world Y); marching starts here. Default 4: the top elevation level (4) is
   * about 2 world units after the hill lift (showcase peak 1.87). Every unit of headroom costs ~25 wasted samples.
   */
  maxY?: number;
  /** Lowest surface (world Y); marching stops here. */
  minY?: number;
  /** Horizontal march step in tiles (smaller = finer, slower). Clamped to at least MIN_PICK_STEP. */
  step?: number;
}

/**
 * World point under a screen position, found by marching the camera ray down through a height field and refining
 * the first crossing by bisection. Works for any camera (including a mid-tween one). Returns the hit on `minY` if
 * the ray never meets the surface.
 */
export function pickGroundAtScreen(
  camera: THREE.Camera,
  sx: number,
  sy: number,
  vw: number,
  vh: number,
  heightAt: (x: number, z: number) => number,
  opts: GroundPickOptions = {}
): { x: number; y: number; z: number } {
  const maxY = opts.maxY ?? 4;
  const minY = opts.minY ?? -3;
  // A zero / negative / NaN step would never advance the march below (an endless loop on the main thread).
  const step = Math.max(MIN_PICK_STEP, opts.step ?? 0.08) || 0.08;
  _ndc.set((sx / vw) * 2 - 1, -(sy / vh) * 2 + 1);
  _ray.setFromCamera(_ndc, camera);
  const o = _ray.ray.origin;
  const d = _ray.ray.direction;
  if (d.y > -1e-6) return { x: o.x, y: o.y, z: o.z }; // looking up / level: nothing below
  const sAt = (y: number) => (y - o.y) / d.y;
  const s0 = sAt(maxY);
  const s1 = sAt(minY);
  const horiz = Math.hypot(d.x, d.z);
  const ds = horiz > 1e-6 ? step / horiz : (s1 - s0) / 64;
  const above = (s: number) => o.y + d.y * s - heightAt(o.x + d.x * s, o.z + d.z * s);
  let prev = s0;
  for (let s = s0 + ds; s <= s1 + ds; s += ds) {
    const cur = Math.min(s, s1);
    if (above(cur) <= 0) {
      let lo = prev;
      let hi = cur;
      for (let k = 0; k < 18; k++) {
        const mid = (lo + hi) / 2;
        if (above(mid) > 0) lo = mid;
        else hi = mid;
      }
      const sh = (lo + hi) / 2;
      return { x: o.x + d.x * sh, y: o.y + d.y * sh, z: o.z + d.z * sh };
    }
    prev = cur;
  }
  return { x: o.x + d.x * s1, y: minY, z: o.z + d.z * s1 };
}
