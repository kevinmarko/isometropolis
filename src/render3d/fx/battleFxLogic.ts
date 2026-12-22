/**
 * Pure rules for the 3D battle effects: which effects are drawn, where a shot is along its arc, and what an impact
 * throws up. No three.js and no DOM here, so every number is covered by `battleFxLogic.test.ts`.
 *
 * Coordinates are sim tile coordinates (the same numbers as `UnitAgent.x / y`); heights are in tiles. The renderers
 * (`projectileFx.ts`, `impactFx.ts`, `battleLight.ts`) turn them into world positions.
 */
import type { ProjectileKind, VisualEffect } from '../../types.ts';
import { hasStarted, projectileKindOf } from '../../sim/war/shotTiming.ts';

export { fxHash } from '../dynamic/incidentFxLogic.ts';
// When a shot flies and when it lands is decided once, in the sim (it sets how long an effect lives); the layers read it.
export {
  LANDING_SEC,
  MAX_LANDING_SHARE,
  effectProgress,
  flightEnd,
  flightProgressAt,
  hasStarted,
  landingProgressAt,
  projectileKindOf,
} from '../../sim/war/shotTiming.ts';
// What a shot in the air has not taken yet (health bars, and units killed by a shot that has not landed): the sim reads
// the same rules to decide who is still on the field.
export { pendingHitHp, shownHp, stillDying } from '../../sim/war/hitHold.ts';

/** Most battle effects drawn at once. The oldest are dropped first. */
export const MAX_BATTLE_FX = 160;

/** Arc apex as a fraction of the shot's horizontal length. */
export const ARC_APEX: Record<ProjectileKind, number> = {
  arrow: 0.25,
  stone: 0.45,
  shell: 0.35,
  cannonball: 0.15,
  bolt: 0,
  spell: 0.1,
};

export interface ProjectilePoint {
  x: number;
  y: number;
  /** Height above the ground in tiles (0 at both ends). */
  h: number;
}

export interface ImpactSpec {
  dust: number;
  sparks: number;
  ring: boolean;
  flash: 'none' | 'arcane' | 'muzzle';
}

/** True for effects the battle layers draw: every projectile, and anything the combat code flagged `battle`. */
export function isBattleFx(fx: VisualEffect): boolean {
  return fx.battle === true || fx.type === 'projectile';
}

/**
 * Camera zoom below which the 3D layers draw nothing (`farLod`), so the flat 2D overlay keeps drawing the effect.
 * Must equal `BLDG_LOD_ZOOM` in renderer3d.ts (battleFxLogic.test.ts checks that).
 */
export const BATTLE_FX_3D_MIN_ZOOM = 0.65;

/**
 * True when the 3D layers draw this effect at this camera zoom, so the 2D overlay in render/sprites.ts must skip it:
 * without the skip every arrow, spark and ring is drawn twice (a flat streak on top of the real arrow).
 */
export function drawnBy3D(fx: VisualEffect, zoom: number, draw3D = true): boolean {
  return draw3D && zoom >= BATTLE_FX_3D_MIN_ZOOM && isBattleFx(fx);
}

/** True for non-battle world disasters and miracles rendered in 3D by `WorldFx3D`. */
export function isWorldFx3D(fx: VisualEffect): boolean {
  if (fx.type === 'meteor' || fx.type === 'lightning' || fx.type === 'faith_mote') return true;
  return !isBattleFx(fx) && (fx.type === 'shockwave' || fx.type === 'banner_pulse');
}

/** True when `WorldFx3D` draws this effect in 3D at `zoom`, so `sprites.ts` skips its 2D canvas shape. */
export function drawnWorldFxBy3D(fx: VisualEffect, zoom: number, draw3D = true): boolean {
  return draw3D && zoom >= BATTLE_FX_3D_MIN_ZOOM && isWorldFx3D(fx);
}

/** True when `WorldFx3D` draws tornadoes in 3D at `zoom`, so `sprites.ts` skips legacy 2D ellipses. */
export function drawnTornadoBy3D(zoom: number, draw3D = true): boolean {
  return draw3D && zoom >= BATTLE_FX_3D_MIN_ZOOM;
}

/** Where the effect's impact lands: its target when it has one, else its own position. */
export function impactPoint(fx: VisualEffect, out: { x: number; y: number } = { x: 0, y: 0 }): { x: number; y: number } {
  out.x = fx.x2 ?? fx.x;
  out.y = fx.y2 ?? fx.y;
  return out;
}

/**
 * Position along a shot's arc at `t01` (0 = shooter, 1 = target). The arc is a parabola whose apex is
 * `ARC_APEX[kind] * length`. `t01` is the share of the FLIGHT, not of the effect's life: use `flightProgressAt` to get
 * it (the shot lands at `flightEnd` and the rest of the life is its landing). Pass `out` from a hot loop to avoid allocating.
 */
export function projectilePoint(fx: VisualEffect, t01: number, out: ProjectilePoint = { x: 0, y: 0, h: 0 }): ProjectilePoint {
  const t = t01 < 0 ? 0 : t01 > 1 ? 1 : t01;
  const x2 = fx.x2 ?? fx.x;
  const y2 = fx.y2 ?? fx.y;
  const dx = x2 - fx.x;
  const dy = y2 - fx.y;
  out.x = fx.x + dx * t;
  out.y = fx.y + dy * t;
  const kind = projectileKindOf(fx);
  const apex = kind ? ARC_APEX[kind] : 0;
  const len = Math.hypot(dx, dy);
  out.h = 4 * apex * len * t * (1 - t);
  return out;
}

const scratchLive: VisualEffect[] = [];

/**
 * The effects to draw this frame: battle effects within `cullR` tiles of the camera target (either end of a shot
 * counts), newest first, at most `MAX_BATTLE_FX`. An effect that has not begun yet (a siege shockwave waiting for its
 * shell, see `hasStarted`) is left out. Reuses one array, so the result is only valid until the next call.
 */
export function selectLiveFx(
  effects: readonly VisualEffect[],
  camX: number,
  camY: number,
  cullR: number,
  out: VisualEffect[] = scratchLive
): VisualEffect[] {
  out.length = 0;
  const r2 = cullR * cullR;
  for (let i = effects.length - 1; i >= 0 && out.length < MAX_BATTLE_FX; i--) {
    const fx = effects[i];
    if (!isBattleFx(fx) || !hasStarted(fx)) continue;
    const dx = fx.x - camX;
    const dy = fx.y - camY;
    let near = dx * dx + dy * dy <= r2;
    if (!near && fx.x2 !== undefined && fx.y2 !== undefined) {
      const ex = fx.x2 - camX;
      const ey = fx.y2 - camY;
      near = ex * ex + ey * ey <= r2;
    }
    if (near) out.push(fx);
  }
  return out;
}

const NO_IMPACT: ImpactSpec = { dust: 0, sparks: 0, ring: false, flash: 'none' };
/** A melee hit's spark burst at the foe (the sim spawns `spark` at the victim's feet with no target). */
const HIT_SPARK_IMPACT: ImpactSpec = { dust: 0, sparks: 3, ring: false, flash: 'none' };
const IMPACT_BY_KIND: Record<ProjectileKind, ImpactSpec> = {
  arrow: { dust: 0, sparks: 2, ring: false, flash: 'none' },
  bolt: { dust: 0, sparks: 2, ring: false, flash: 'none' },
  stone: { dust: 10, sparks: 0, ring: true, flash: 'none' },
  shell: { dust: 10, sparks: 0, ring: true, flash: 'none' },
  cannonball: { dust: 10, sparks: 0, ring: true, flash: 'none' },
  spell: { dust: 0, sparks: 0, ring: false, flash: 'arcane' },
};
const SHOCKWAVE_IMPACT: ImpactSpec = { dust: 0, sparks: 0, ring: true, flash: 'none' };
const MUZZLE_IMPACT: ImpactSpec = { dust: 0, sparks: 0, ring: false, flash: 'muzzle' };

/** What lands where the effect ends. The returned objects are shared and must not be modified. */
export function impactSpec(fx: VisualEffect): ImpactSpec {
  const kind = projectileKindOf(fx);
  if (kind) return IMPACT_BY_KIND[kind];
  if (fx.type === 'shockwave') return SHOCKWAVE_IMPACT;
  if (fx.type === 'muzzle_smoke') return MUZZLE_IMPACT;
  if (fx.type === 'spark' && fx.label === undefined) return HIT_SPARK_IMPACT;
  return NO_IMPACT;
}
