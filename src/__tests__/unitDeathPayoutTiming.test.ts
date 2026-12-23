import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import type { Civilization, UnitAgent, UnitRole, VisualEffect } from '../types.ts';
import { deathLandIn, pendingHitHp, stillDying } from '../sim/war/hitHold.ts';
import { flightEnd } from '../sim/war/shotTiming.ts';
import { markUnitHazardKilled } from '../sim/warfare.ts';

/**
 * What a kill is worth (a boss's bounty and its SLAYN! label and chronicle line and champion relic, an invasion leader's
 * reward, a raider's gold and faith) used to be paid in the step the lethal shot was FIRED, while the body stayed on
 * screen until the shot landed (`dyingUnits`). It is now paid on the step the body goes. A kill that needs no shot in the
 * air (a sword blow, a context that cannot run things later) pays at once, as it always did.
 */

function arena(w: WorldState, cx: number, cy: number): void {
  for (let y = cy - 12; y <= cy + 12; y++) {
    for (let x = cx - 12; x <= cx + 12; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = null;
      t.resourceNode = 'none';
    }
  }
}

function declareWar(a: Civilization, b: Civilization): void {
  a.relations[b.id] = 'war';
  b.relations[a.id] = 'war';
}

function spawn(w: WorldState, civ: Civilization, role: UnitRole, x: number, y: number, extra: Partial<UnitAgent> = {}): UnitAgent {
  return w.spawnUnit({
    role,
    civId: civ.id,
    x: x + 0.5,
    y: y + 0.5,
    tx: x + 0.5,
    ty: y + 0.5,
    state: 'idle',
    homeX: x,
    homeY: y,
    carryType: 'none',
    carryAmount: 0,
    hp: 100000,
    maxHp: 100000,
    attack: 20,
    cooldown: 0,
    era: civ.era,
    animPhase: 0,
    stateTimer: 0.2,
    ...extra,
  } as Omit<UnitAgent, 'id'>);
}

/** A shot already in the air at `unit`: an arrow that takes `hp` and lands `flightSec` from now. */
function arrowAt(w: WorldState, unit: UnitAgent, hp: number, flightSec: number): VisualEffect {
  const maxTimer = 0.5;
  const fx = {
    type: 'projectile',
    projectileKind: 'arrow',
    x: unit.x - 4,
    y: unit.y,
    x2: unit.x,
    y2: unit.y,
    maxTimer,
    // `timer` runs down from maxTimer; the arrow lands when it reaches maxTimer * (1 - flightEnd)
    timer: maxTimer * (1 - flightEnd({ type: 'projectile', projectileKind: 'arrow', x2: unit.x, maxTimer })) + flightSec,
    color: '#fff',
    battle: true,
    hit: { unitId: unit.id, hp },
  } as Omit<VisualEffect, 'id'>;
  w.spawnEffect(fx);
  return w.effects[w.effects.length - 1];
}

/** A world with the player (a) and a rival (b) at war, a clear arena, and a mythic boss at (110, 110) that is already dead. */
function deadBoss(extra: Partial<UnitAgent> = {}) {
  const w = new WorldState('living_pantheon', 777);
  const a = w.getChosenCiv();
  const b = w.civs.find((c) => c.isAlive && c.id !== a.id)!;
  arena(w, 110, 110);
  declareWar(a, b);
  const boss = spawn(w, b, 'dragon', 110, 110, { hp: -5, maxHp: 400, ...extra });
  return { w, a, b, boss };
}

/** Steps in 0.02 s frames until `done()`; returns the frames it took (and fails after `limit` of them). */
function stepUntil(w: WorldState, done: () => boolean, limit = 200): number {
  let frames = 0;
  while (!done()) {
    w.stepRealtime(0.02);
    if (++frames > limit) throw new Error('never happened');
  }
  return frames;
}

describe('deathLandIn: how long until a casualty is gone', () => {
  const unit = (hp: number) => ({ id: 7, hp, maxHp: 100 });
  const fxAt = (id: number, hp: number, flightSec: number): VisualEffect => {
    const w = new WorldState('living_pantheon', 777);
    const u = spawn(w, w.getChosenCiv(), 'soldier', 110, 110);
    const fx = arrowAt(w, { ...u, id }, hp, flightSec);
    return fx;
  };

  it('is 0 for a unit that is alive, or one with no shot in the air', () => {
    expect(deathLandIn(unit(10), [fxAt(7, 10, 0.2)])).toBe(0);
    expect(deathLandIn(unit(-5), [])).toBe(0);
  });

  it('is the time until the shot lands', () => {
    expect(deathLandIn(unit(-5), [fxAt(7, 20, 0.2)])).toBeCloseTo(0.2, 6);
  });

  it('ignores a shot that has already landed and a shot at somebody else', () => {
    expect(deathLandIn(unit(-5), [fxAt(7, 20, -0.01)])).toBe(0);
    expect(deathLandIn(unit(-5), [fxAt(8, 20, 0.2)])).toBe(0);
  });

  it('is when the nearer shot lands if that one takes the last hit point, not when the last shot lands', () => {
    // 10 + 10 in the air at a unit 15 below zero: after the first lands only 10 is left to take, and the bar is empty
    const near = fxAt(7, 10, 0.1);
    const far = fxAt(7, 10, 0.3);
    expect(deathLandIn(unit(-15), [far, near])).toBeCloseTo(0.1, 6);
    // 5 below zero: the first leaves 10 in the air, so the unit is still on its feet until the second lands
    expect(deathLandIn(unit(-5), [far, near])).toBeCloseTo(0.3, 6);
  });

  it('agrees with stillDying: the body is on screen exactly until the time it returns', () => {
    const w = new WorldState('living_pantheon', 777);
    const u = spawn(w, w.getChosenCiv(), 'soldier', 110, 110, { hp: -5, maxHp: 100 });
    w.units = [];
    arrowAt(w, u, 20, 0.2);
    const wait = deathLandIn(u, w.effects);
    expect(stillDying(u, pendingHitHp(w.effects))).toBe(true);
    for (const fx of w.effects) fx.timer -= wait - 0.001; // a moment before it lands
    expect(stillDying(u, pendingHitHp(w.effects))).toBe(true);
    for (const fx of w.effects) fx.timer -= 0.002; // a moment after
    expect(stillDying(u, pendingHitHp(w.effects))).toBe(false);
  });
});

describe('a raider killed by an archer pays when the arrow lands', () => {
  function raiderKilledByArcher() {
    const w = new WorldState('living_pantheon', 777);
    const a = w.getChosenCiv();
    const b = w.civs.find((c) => c.isAlive && c.id !== a.id)!;
    arena(w, 110, 110);
    const shooter = spawn(w, a, 'archer', 110, 110);
    const foe = spawn(w, b, 'soldier', 113, 110, { hp: 3, maxHp: 100, isRaider: true });
    w.faith = 0;
    const goldBefore = a.gold;
    for (let i = 0; i < 12; i++) {
      declareWar(a, b);
      shooter.hp = shooter.maxHp;
      w.stepRealtime(0.1);
      if (!w.units.includes(foe)) return { w, a, foe, goldBefore };
    }
    throw new Error('the archer never killed the raider');
  }

  it('nothing is paid while the arrow flies, and all of it is paid on the step the body goes', () => {
    const { w, a, foe, goldBefore } = raiderKilledByArcher();
    expect(w.dyingUnits).toContain(foe);
    expect(a.gold).toBe(goldBefore); // no gold yet
    expect(w.faith).toBe(0); // no faith yet
    let steps = 0;
    while (w.dyingUnits.includes(foe)) {
      expect(a.gold).toBe(goldBefore);
      expect(w.faith).toBe(0);
      w.stepRealtime(0.02);
      if (++steps > 100) throw new Error('the body never went');
    }
    expect(steps).toBeGreaterThan(0); // it really was in the air for a while
    expect(a.gold - goldBefore).toBe(8); // paid by the step the body went, not a step later
    expect(w.faith).toBe(4);
    for (let i = 0; i < 15; i++) w.stepRealtime(0.02); // a little longer: it is not paid a second time
    expect(a.gold - goldBefore).toBe(8);
    expect(w.faith).toBe(4);
  });

  it('a raider killed by a sword blow has no shot in the air and pays at once', () => {
    const w = new WorldState('living_pantheon', 777);
    const a = w.getChosenCiv();
    const b = w.civs.find((c) => c.isAlive && c.id !== a.id)!;
    arena(w, 110, 110);
    spawn(w, a, 'soldier', 110, 110);
    const foe = spawn(w, b, 'soldier', 111, 110, { hp: 3, maxHp: 100, isRaider: true });
    w.faith = 0;
    const goldBefore = a.gold;
    for (let i = 0; i < 12 && w.units.includes(foe); i++) {
      declareWar(a, b);
      w.stepRealtime(0.1);
    }
    expect(w.units).not.toContain(foe);
    expect(w.dyingUnits).not.toContain(foe);
    expect(a.gold - goldBefore).toBe(8);
    expect(w.faith).toBe(4);
  });
});

describe('a boss killed by a shot pays when the shot lands', () => {
  it('its bounty, SLAYN! label, chronicle line and relic all wait for the body to go', () => {
    const { w, a, boss } = deadBoss();
    arrowAt(w, boss, 20, 0.2);
    w.faith = 0;
    const goldBefore = a.gold;
    const loreBefore = a.knowledge;
    const relicsBefore = w.relics.filter((r) => r.unlocked).length;
    const slain = () => w.effects.filter((e) => e.label?.startsWith('SLAYN!')).length;
    const vanquished = () => w.chronicle.filter((c) => c.text.includes('was vanquished')).length;

    w.stepRealtime(0.02); // the step that collects the casualty
    expect(w.units).not.toContain(boss); // out of the sim at once
    expect(w.dyingUnits).toContain(boss); // still drawn
    expect(a.gold).toBe(goldBefore);
    expect(w.faith).toBe(0);
    expect(slain()).toBe(0);
    expect(vanquished()).toBe(0);
    expect(w.relics.filter((r) => r.unlocked).length).toBe(relicsBefore);

    stepUntil(w, () => !w.dyingUnits.includes(boss));
    // paid on the same step the body went
    expect(a.gold - goldBefore).toBe(120);
    expect(a.knowledge - loreBefore).toBeGreaterThanOrEqual(90); // plus a hair of lore the civ studies on its own
    expect(a.knowledge - loreBefore).toBeLessThan(91);
    expect(w.faith).toBe(60);
    expect(slain()).toBe(1);
    expect(vanquished()).toBe(1);
    expect(w.relics.filter((r) => r.unlocked).length).toBe(relicsBefore + 1);
    expect(w.chronicle.filter((c) => c.text.includes('CHAMPION RELIC CLAIMED'))).toHaveLength(1);

    for (let i = 0; i < 15; i++) w.stepRealtime(0.02);
    expect(a.gold - goldBefore).toBe(120); // once
    expect(w.faith).toBe(60);
    expect(slain()).toBeLessThanOrEqual(1);
    expect(vanquished()).toBe(1);
  });

  it('a boss finished by a blow that needs no shot pays at once', () => {
    const { w, a, boss } = deadBoss();
    const goldBefore = a.gold;
    w.stepRealtime(0.02);
    expect(w.dyingUnits).not.toContain(boss);
    expect(a.gold - goldBefore).toBe(120);
    expect(w.chronicle.some((c) => c.text.includes('was vanquished'))).toBe(true);
  });

  it('a boss the player summoned pays its smaller faith and drops no relic, still at landing', () => {
    const { w, a, boss } = deadBoss({ playerSummoned: true });
    arrowAt(w, boss, 20, 0.2);
    w.faith = 0;
    const relicsBefore = w.relics.filter((r) => r.unlocked).length;
    w.stepRealtime(0.02);
    expect(w.faith).toBe(0);
    stepUntil(w, () => !w.dyingUnits.includes(boss));
    expect(w.faith).toBe(w.infiniteMana ? 60 : 25);
    expect(w.relics.filter((r) => r.unlocked).length).toBe(relicsBefore);
    expect(a.gold).toBeGreaterThan(0);
  });

  it('a boss that burned to death has no shot in the air: its line is written at once and no spoils are paid', () => {
    const { w, a, boss } = deadBoss({ playerSummoned: true });
    markUnitHazardKilled(boss);
    arrowAt(w, boss, 20, 0.2); // even with a shot in the air at it
    const goldBefore = a.gold;
    w.faith = 0;
    w.stepRealtime(0.02);
    expect(w.chronicle.some((c) => c.text.includes('perished in natural hazards'))).toBe(true);
    for (let i = 0; i < 30; i++) w.stepRealtime(0.05);
    expect(a.gold).toBe(goldBefore);
    expect(w.faith).toBe(0);
  });
});

describe('an invasion leader killed by a shot pays when the shot lands', () => {
  it('gold, lore, faith and its relic wait for the body', () => {
    const w = new WorldState('living_pantheon', 777);
    const a = w.getChosenCiv();
    const b = w.civs.find((c) => c.isAlive && c.id !== a.id)!;
    arena(w, 110, 110);
    const leader = spawn(w, b, 'soldier', 110, 110, { hp: -5, maxHp: 100, isInvasionLeader: true });
    arrowAt(w, leader, 20, 0.2);
    w.faith = 0;
    const goldBefore = a.gold;
    const loreBefore = a.knowledge;
    const relicsBefore = w.relics.filter((r) => r.unlocked).length;
    w.stepRealtime(0.02);
    expect(w.dyingUnits).toContain(leader);
    expect(a.gold).toBe(goldBefore);
    expect(w.faith).toBe(0);
    expect(w.relics.filter((r) => r.unlocked).length).toBe(relicsBefore);
    stepUntil(w, () => !w.dyingUnits.includes(leader));
    expect(a.gold - goldBefore).toBe(55);
    expect(a.knowledge - loreBefore).toBeGreaterThanOrEqual(35);
    expect(a.knowledge - loreBefore).toBeLessThan(36);
    expect(w.faith).toBe(25);
    expect(w.relics.filter((r) => r.unlocked).length).toBe(relicsBefore + 1);
  });
});

describe('the pay-out is never lost or doubled', () => {
  it('a context that cannot run things later pays at once, as it always did', () => {
    const { w, a, boss } = deadBoss();
    (w as unknown as { runLater?: unknown }).runLater = undefined;
    arrowAt(w, boss, 20, 0.2);
    const goldBefore = a.gold;
    w.stepRealtime(0.02);
    expect(a.gold - goldBefore).toBe(120);
  });

  it('a save while the shot is still flying pays the bounty first, so a save never loses it', () => {
    const { w, a, boss } = deadBoss();
    arrowAt(w, boss, 20, 0.2);
    w.faith = 0;
    const goldBefore = a.gold;
    w.stepRealtime(0.02);
    expect(a.gold).toBe(goldBefore);
    const loaded = WorldState.deserialize(w.serialize());
    expect(a.gold - goldBefore).toBe(120);
    expect(loaded.getChosenCiv().gold).toBe(a.gold);
    expect(loaded.faith).toBe(60);
    for (let i = 0; i < 15; i++) loaded.stepRealtime(0.02);
    expect(loaded.getChosenCiv().gold).toBe(a.gold); // and the loaded world does not pay it again
    expect(loaded.faith).toBe(60);
  });

  it('pausing does not strand it: the effect clock that runs while paused also delivers it', () => {
    const { w, a, boss } = deadBoss();
    arrowAt(w, boss, 20, 0.2);
    const goldBefore = a.gold;
    w.stepRealtime(0.02);
    expect(a.gold).toBe(goldBefore);
    for (let i = 0; i < 40; i++) w.stepVisualEffectsRealtime(0.02); // the game is paused: only the effect clock runs
    expect(a.gold - goldBefore).toBe(120);
  });

  it('two casualties of two shots are each paid once', () => {
    const w = new WorldState('living_pantheon', 777);
    const a = w.getChosenCiv();
    const b = w.civs.find((c) => c.isAlive && c.id !== a.id)!;
    arena(w, 110, 110);
    const r1 = spawn(w, b, 'soldier', 108, 110, { hp: -5, maxHp: 100, isRaider: true });
    const r2 = spawn(w, b, 'soldier', 112, 110, { hp: -5, maxHp: 100, isRaider: true });
    arrowAt(w, r1, 20, 0.2);
    arrowAt(w, r2, 20, 0.2);
    const goldBefore = a.gold;
    w.faith = 0;
    w.stepRealtime(0.02);
    expect(a.gold).toBe(goldBefore);
    stepUntil(w, () => w.dyingUnits.length === 0);
    expect(a.gold - goldBefore).toBe(16);
    expect(w.faith).toBe(8);
  });
});
