/**
 * When a shot flies and when it lands, as one definition for the sim (which sets how long an effect lives) and the
 * renderers (which draw the flight and the landing). Pure numbers: no three.js, no DOM.
 *
 * A projectile is one `VisualEffect` that the sim deletes the moment its timer runs out, so there is nowhere else for
 * the landing to live than inside the shot's own life. The life is therefore split in two:
 *
 *   |<------- flight ------->|<------ landing ------>|
 *   0                    flightEnd                    1     (progress through the effect's life)
 *
 * The sim adds `LANDING_SEC[kind]` to the flight time it already chose, so the shot flies exactly as long as before and
 * the dust, ring and ground light play after it arrives. (Before this split the landing was the last 35% of the same
 * life, so it started while the shot was still in the air and was cut off the instant the shot touched down.)
 *
 * An effect can also START late: a timer larger than its `maxTimer` means "not begun yet" (`hasStarted`). The sim uses
 * that to hold a siege shot's shockwave back until the shell arrives.
 */
import type { ProjectileKind, VisualEffect } from '../../types.ts';

/** The fields of an effect these rules read, so a record that is not spawned yet (no `id`) can be asked too. */
export type ShotLike = Pick<VisualEffect, 'type' | 'projectileKind' | 'x2'>;
type TimedShot = ShotLike & Pick<VisualEffect, 'maxTimer'>;

/** Seconds the landing of each kind of shot plays after the shot arrives. Heavy shots leave a longer mark. */
export const LANDING_SEC: Record<ProjectileKind, number> = {
  arrow: 0.12,
  bolt: 0.12,
  spell: 0.32,
  stone: 0.55,
  shell: 0.55,
  cannonball: 0.5,
};

/**
 * Most of an effect's life a landing may take. An effect spawned with a short life (a test fixture, an old call site)
 * keeps at least the rest of it as visible flight instead of being all landing.
 */
export const MAX_LANDING_SHARE = 0.65;

/**
 * The look of a projectile effect, or null for anything else. A projectile with no `projectileKind` is an arrow when
 * it has a target (`x2`), and impact-only (null) when it has none.
 */
export function projectileKindOf(fx: ShotLike): ProjectileKind | null {
  if (fx.type !== 'projectile') return null;
  if (fx.projectileKind) return fx.projectileKind;
  return fx.x2 !== undefined ? 'arrow' : null;
}

/** Seconds a shot of this kind's landing plays; 0 for anything that is not a flying shot. */
export function landingSecOf(fx: ShotLike): number {
  const kind = projectileKindOf(fx);
  return kind ? LANDING_SEC[kind] : 0;
}

/**
 * Flight time plus the landing that follows it: what the sim should use as the shot's `timer` and `maxTimer`.
 * `flightSec` is how long the shot should be in the air.
 */
export function shotLifeSec(kind: ProjectileKind, flightSec: number): number {
  return flightSec + LANDING_SEC[kind];
}

/**
 * Progress (0..1) through the effect's life at which the shot touches down. 1 for an effect with no landing (anything
 * that is not a shot, or an effect with no life), so it is "all flight".
 */
export function flightEnd(fx: TimedShot): number {
  if (!(fx.maxTimer > 0)) return 1;
  const kind = projectileKindOf(fx);
  if (!kind) return 1;
  const share = Math.min(MAX_LANDING_SHARE, LANDING_SEC[kind] / fx.maxTimer);
  return 1 - share;
}

/**
 * Seconds from now until a shot at a target touches down, for an effect that has just been spawned. 0 for anything that
 * is not a flying shot (a melee blow, a sapper's blast): those hit at once. A sim rule that should look like it happens
 * when the shell lands (the BREACH! ring) waits this long.
 */
export function flightSecOf(fx: TimedShot): number {
  if (projectileKindOf(fx) === null || fx.x2 === undefined) return 0;
  return flightEnd(fx) * fx.maxTimer;
}

/** 0..1 along the flight (1 once it has landed), for a shot at progress `t01` of its life. */
export function flightProgressAt(fx: TimedShot, t01: number): number {
  const end = flightEnd(fx);
  if (!(end > 0)) return 1;
  const f = t01 / end;
  return f < 0 ? 0 : f > 1 ? 1 : f;
}

/** 0 until the shot lands, then 0..1 through its landing. */
export function landingProgressAt(fx: TimedShot, t01: number): number {
  const end = flightEnd(fx);
  if (end >= 1) return 0;
  const l = (t01 - end) / (1 - end);
  return l < 0 ? 0 : l > 1 ? 1 : l;
}

/** Progress 0..1 through an effect's life (0 = just spawned, 1 = about to expire). */
export function effectProgress(fx: Pick<VisualEffect, 'timer' | 'maxTimer'>): number {
  if (fx.maxTimer <= 0) return 1;
  const t = 1 - fx.timer / fx.maxTimer;
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

/** True once the effect has begun. An effect whose timer is still above its `maxTimer` is waiting (see the header). */
export function hasStarted(fx: Pick<VisualEffect, 'timer' | 'maxTimer'>): boolean {
  return fx.timer <= fx.maxTimer;
}
