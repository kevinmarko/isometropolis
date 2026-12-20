/**
 * What a shot in the air has not taken yet, as one definition for the sim (which decides who is still on the field) and
 * the renderers (health bars and bodies). Pure numbers: no three.js, no DOM.
 *
 * The sim takes a hit's hit points off the moment the shot is FIRED, and the shot then flies for up to ~0.4 s. Two things
 * on screen would otherwise run ahead of the arrow or shell:
 *
 *  - the unit's health bar drops early. A shot carries what its hit took (`VisualEffect.hit`); the bar adds it back
 *    (`shownHp`) until the shot touches down, which is the same moment `projectileFx` stops drawing it and `impactFx`
 *    starts the landing.
 *  - a unit the shot KILLS is removed from `WorldState.units` in the very step the shot is fired, so it would vanish
 *    before anything reached it. The sim keeps it in `WorldState.dyingUnits` and the renderers draw it while
 *    `stillDying` holds.
 *
 * Nothing in the sim reads any of this back: it is display bookkeeping, and it is not saved.
 */
import type { UnitAgent, VisualEffect } from '../../types.ts';
import { effectProgress, flightEnd, projectileKindOf } from './shotTiming.ts';

const NO_HITS: ReadonlyMap<number, number> = new Map();

/**
 * Hit points that shots still in the air have not taken yet, by unit id.
 *
 * Returns a shared empty map when nothing is in flight, so a quiet frame allocates nothing.
 */
export function pendingHitHp(effects: readonly VisualEffect[]): ReadonlyMap<number, number> {
  let held: Map<number, number> | null = null;
  for (const fx of effects) {
    const hit = fx.hit;
    if (!hit || !(hit.hp > 0) || projectileKindOf(fx) === null) continue;
    // 1e-9: a shot exactly at its target counts as landed (the same allowance projectileFx gives the touchdown frame)
    if (effectProgress(fx) + 1e-9 >= flightEnd(fx)) continue;
    if (!held) held = new Map();
    held.set(hit.unitId, (held.get(hit.unitId) ?? 0) + hit.hp);
  }
  return held ?? NO_HITS;
}

/** The hit points a unit's health bar shows: what it has, plus what the shots in the air have not taken yet. */
export function shownHp(hp: number, maxHp: number, held: number | undefined): number {
  return held ? Math.min(maxHp, hp + held) : hp;
}

/**
 * True while a unit the sim has killed should still be on screen: it has no hit points left, yet the shots in the air at
 * it have not taken them all yet (`shownHp` is still above 0). A unit a sword blow already finished, or one with a few
 * hit points left, is not dying: its blow landed at once.
 */
export function stillDying(u: Pick<UnitAgent, 'id' | 'hp' | 'maxHp'>, held: ReadonlyMap<number, number>): boolean {
  if (u.hp > 0) return false;
  const inAir = held.get(u.id);
  return inAir !== undefined && shownHp(u.hp, u.maxHp, inAir) > 0;
}
