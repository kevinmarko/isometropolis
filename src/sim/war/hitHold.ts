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
 * A shot at a BUILDING has the same lead and more to show for it: the sim rewrites the tile at once (hit points, maybe a
 * fire, maybe ruins). A building is not drawn per frame but baked into a merged chunk mesh, so the renderer holds the
 * chunk's old picture (`ChunkShotHold`) and the new flames and ruin smoke (`FreshFireHold`) until `pendingBuildingHits`
 * says the shot has landed.
 *
 * Nothing in the sim reads any of this back: it is display bookkeeping, and it is not saved.
 */
import { MAP_SIZE } from '../../types.ts';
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

/**
 * Seconds from now until a unit the sim has just killed stops being drawn: how long the shots still in the air at it take
 * to bring its shown hit points (`shownHp`) down to nothing, which is the moment `stillDying` turns false. 0 for a unit
 * that is not dying (a melee kill, or a shot that already landed), so whatever waits for it acts at once.
 *
 * Hits land one by one, and the body goes when the hit that takes the last shown hit point lands, not when the last shot
 * does: two arrows fired together at a unit that the nearer one kills see the body go with the nearer one. The wait is
 * counted down on the same clock as the shots' own timers and carries the same `1e-9` allowance as `pendingHitHp`, so a
 * result queued for this many seconds arrives on the same step the body goes and never one step after it.
 */
export function deathLandIn(u: Pick<UnitAgent, 'id' | 'hp' | 'maxHp'>, effects: readonly VisualEffect[]): number {
  if (u.hp > 0) return 0;
  const hits: Array<{ sec: number; hp: number }> = [];
  let total = 0;
  for (const fx of effects) {
    const hit = fx.hit;
    if (!hit || hit.unitId !== u.id || !(hit.hp > 0) || projectileKindOf(fx) === null) continue;
    if (effectProgress(fx) + 1e-9 >= flightEnd(fx)) continue;
    hits.push({ sec: Math.max(0, fx.timer - fx.maxTimer * (1 - flightEnd(fx) + 1e-9)), hp: hit.hp });
    total += hit.hp;
  }
  if (hits.length === 0) return 0;
  hits.sort((a, b) => a.sec - b.sec);
  for (const h of hits) {
    total -= h.hp;
    if (!(shownHp(u.hp, u.maxHp, total) > 0)) return h.sec;
  }
  return 0;
}

/* ------------------------------------------------------------------------------------------------------------- */
/* Buildings                                                                                                      */
/* ------------------------------------------------------------------------------------------------------------- */

const NO_BUILDING_HITS: ReadonlySet<number> = new Set();

/** The key a tile has in `pendingBuildingHits`. */
export function tileKey(x: number, y: number): number {
  return y * MAP_SIZE + x;
}

/**
 * The tiles that have a shot still in the air at their building: both the tile the shot hits and the origin tile the
 * building is drawn from, as `tileKey`s. Same "touched down" test as `pendingHitHp`, so a building changes on the frame
 * its shot lands.
 *
 * Returns a shared empty set when nothing is in flight, so a quiet frame allocates nothing.
 */
export function pendingBuildingHits(effects: readonly VisualEffect[]): ReadonlySet<number> {
  let held: Set<number> | null = null;
  for (const fx of effects) {
    const hit = fx.structHit;
    if (!hit || projectileKindOf(fx) === null) continue;
    if (effectProgress(fx) + 1e-9 >= flightEnd(fx)) continue;
    if (!held) held = new Set();
    held.add(tileKey(hit.x, hit.y));
    held.add(tileKey(hit.ox, hit.oy));
  }
  return held ?? NO_BUILDING_HITS;
}

/** Longest a building's picture waits, however many shots follow each other at it (seconds). */
export const MAX_BUILDING_HOLD_SEC = 0.5;
/** After a hold ends at the cap, how long before the same chunk may be held again (seconds). */
export const BUILDING_REHOLD_GAP_SEC = 0.5;

/**
 * Which renderer chunks keep their old picture because a shot is in the air at one of their buildings.
 *
 * `step` is called once a frame with the chunks that have a shot in the air. A chunk joins when a shot arrives, and the
 * signature it had on screen is frozen (`sigs`): while the renderer sees no change, it does not rebuild the chunk, so
 * the building keeps the look it was last drawn with. A chunk leaves when its shots have landed.
 *
 * It can never hold a building's look for long. A siege train that fires every few tenths of a second would otherwise keep
 * one chunk waiting for the whole barrage, and the building would look untouched until the guns stopped. So a hold ends
 * after `MAX_BUILDING_HOLD_SEC` even with shots still flying, and the chunk cannot be held again for
 * `BUILDING_REHOLD_GAP_SEC`: during a barrage the look is at most half a second behind, never frozen.
 *
 * Pure bookkeeping (no three.js): `renderer3d.ts` owns one and feeds it.
 */
export class ChunkShotHold {
  private readonly held = new Map<number, { sig: number; since: number }>();
  private readonly noHoldUntil = new Map<number, number>();
  /** Chunk index -> the signature it is frozen at. Read by `computeChunkSignature`. */
  readonly sigs = new Map<number, number>();

  get size(): number {
    return this.held.size;
  }

  /**
   * @param inAir chunk indexes with a shot in the air at one of their buildings
   * @param shownSig the signature of what a chunk's meshes were built from, or undefined when it has no meshes yet
   * @returns the chunks that stopped being held this step: the caller rebuilds them now
   */
  step(inAir: ReadonlySet<number>, nowSec: number, shownSig: (idx: number) => number | undefined): number[] {
    const released: number[] = [];
    for (const [idx, h] of this.held) {
      const expired = nowSec - h.since >= MAX_BUILDING_HOLD_SEC;
      if (inAir.has(idx) && !expired) continue;
      this.held.delete(idx);
      this.sigs.delete(idx);
      if (expired) this.noHoldUntil.set(idx, nowSec + BUILDING_REHOLD_GAP_SEC);
      released.push(idx);
    }
    for (const idx of inAir) {
      if (this.held.has(idx)) continue;
      if (nowSec < (this.noHoldUntil.get(idx) ?? -Infinity)) continue;
      const sig = shownSig(idx);
      if (sig === undefined) continue;
      this.held.set(idx, { sig, since: nowSec });
      this.sigs.set(idx, sig);
    }
    // Keep the gap table small: a gap that has run out says nothing more.
    if (this.noHoldUntil.size > 0) {
      for (const [idx, until] of this.noHoldUntil) if (nowSec >= until) this.noHoldUntil.delete(idx);
    }
    return released;
  }

  /** Lets a chunk go at once (it must be rebuilt for another reason). */
  release(idx: number): boolean {
    this.sigs.delete(idx);
    return this.held.delete(idx);
  }

  clear(): void {
    this.held.clear();
    this.sigs.clear();
    this.noHoldUntil.clear();
  }
}

/**
 * A fire that a shot started waits for the shot. The sim starts the incident when the shot is FIRED, so its flames would
 * burn over a building that still looks untouched. An incident first seen while a shot is in the air at its building is
 * "born in the air": hidden until the shots at that building have landed, or `MAX_BUILDING_HOLD_SEC` has passed. A fire
 * that was already burning is not hidden when another shell arrives.
 */
export class FreshFireHold {
  private readonly bornAt = new Map<number, number>();
  private readonly known = new Set<number>();

  /** How many incidents are remembered. */
  get size(): number {
    return this.known.size;
  }

  /** True while the incident's flames should stay out of the picture. Call once per incident per frame. */
  hidden(incidentId: number, x: number, y: number, inAir: ReadonlySet<number>, nowSec: number): boolean {
    if (!this.known.has(incidentId)) {
      this.known.add(incidentId);
      if (inAir.has(tileKey(x, y))) this.bornAt.set(incidentId, nowSec);
      else return false;
    }
    const born = this.bornAt.get(incidentId);
    if (born === undefined) return false;
    if (inAir.has(tileKey(x, y)) && nowSec - born < MAX_BUILDING_HOLD_SEC) return true;
    this.bornAt.delete(incidentId);
    return false;
  }

  /** Forgets incidents that are gone, so the tables stay small. */
  prune(liveIds: ReadonlySet<number>): void {
    for (const id of this.known) {
      if (!liveIds.has(id)) {
        this.known.delete(id);
        this.bornAt.delete(id);
      }
    }
  }

  clear(): void {
    this.known.clear();
    this.bornAt.clear();
  }
}
