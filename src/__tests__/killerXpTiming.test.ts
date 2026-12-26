import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import type { Civilization, Tile, UnitAgent, UnitRole } from '../types.ts';
import { getUnitVeterancyRank } from '../sim/constants.ts';
import { pendingBuildingHits, pendingHitHp, tileKey } from '../sim/war/hitHold.ts';
import { flightEnd } from '../sim/war/shotTiming.ts';

/**
 * A unit's combat XP, and the rank-up it can bring (gold stars over its head, 15% more hit points, a quarter of them
 * healed, and a harder hit from then on), used to be taken in the step the shot was FIRED. The arrow was still in the
 * air, so the stars and the bigger health bar appeared up to 0.4 s before anything had been hit. They now arrive on the
 * step the shot lands, together with the body going or the building changing. A blow that hits at once (a sword) still
 * pays at once.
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

/** One XP short of the first rank-up (40) for the +15 a non-lethal shot earns, and for a kill's +35 alike. */
const ALMOST_RANKED = 39;

/** An archer at (110, 110) with a foe 3 tiles east. `foeHp` 3 means the first volley kills it. */
function archerVsFoe(foeHp: number, opts: { raider?: boolean } = {}) {
  const w = new WorldState('living_pantheon', 777);
  const a = w.getChosenCiv();
  const b = w.civs.find((c) => c.isAlive && c.id !== a.id)!;
  arena(w, 110, 110);
  const archer = spawn(w, a, 'archer', 110, 110, { hp: 60, maxHp: 100, xp: ALMOST_RANKED });
  const foe = spawn(w, b, 'soldier', 113, 110, { hp: foeHp, maxHp: Math.max(foeHp, 100), attack: 0, isRaider: opts.raider ?? false });
  return { w, a, b, archer, foe };
}

const STEP = 0.02;

/** Steps until the shot at `foe` is in the air (it was just fired this step). */
function stepUntilFired(w: WorldState, a: Civilization, b: Civilization, foe: UnitAgent, limit = 120): void {
  for (let i = 0; i < limit; i++) {
    declareWar(a, b);
    w.stepRealtime(STEP);
    if (pendingHitHp(w.effects).has(foe.id)) return;
  }
  throw new Error('no shot was ever fired');
}

describe('a ranged shot: the killer is promoted when the shot lands, not when it is fired', () => {
  it('a kill: XP, stars, bigger health bar and heal all wait until the body goes', () => {
    const { w, a, b, archer, foe } = archerVsFoe(3, { raider: true });
    stepUntilFired(w, a, b, foe);
    expect(w.units).not.toContain(foe); // the sim already counts it dead; the arrow is still flying
    let framesInAir = 0;
    while (pendingHitHp(w.effects).has(foe.id)) {
      expect(archer.xp).toBe(ALMOST_RANKED);
      expect(getUnitVeterancyRank(archer.xp ?? 0)).toBe(0);
      expect(archer.maxHp).toBe(100);
      expect(archer.hp).toBeLessThan(61); // only the slow natural regeneration, no heal yet
      framesInAir++;
      w.stepRealtime(STEP);
    }
    expect(framesInAir).toBeGreaterThan(0); // it really was in the air for a while
    // the step the shot landed: the whole promotion arrives at once, not a step later
    expect(archer.xp).toBe(ALMOST_RANKED + 35);
    expect(getUnitVeterancyRank(archer.xp ?? 0)).toBe(1);
    expect(archer.maxHp).toBe(115);
    const healed = 60 + Math.round(115 * 0.25); // the quarter heal, plus a little natural regeneration
    expect(archer.hp).toBeGreaterThanOrEqual(healed);
    expect(archer.hp).toBeLessThan(healed + 1);
  });

  it('a hit that does not kill: its XP waits for the shot too', () => {
    const { w, a, b, archer, foe } = archerVsFoe(100000);
    stepUntilFired(w, a, b, foe);
    while (pendingHitHp(w.effects).has(foe.id)) {
      expect(archer.xp).toBe(ALMOST_RANKED);
      w.stepRealtime(STEP);
    }
    expect(archer.xp).toBe(ALMOST_RANKED + 15);
    expect(getUnitVeterancyRank(archer.xp ?? 0)).toBe(1);
    expect(archer.maxHp).toBe(115);
  });

  it('the XP is not paid twice, however long the fight goes on', () => {
    const { w, a, b, archer, foe } = archerVsFoe(3, { raider: true });
    stepUntilFired(w, a, b, foe);
    while (pendingHitHp(w.effects).has(foe.id)) w.stepRealtime(STEP);
    for (let i = 0; i < 40; i++) w.stepRealtime(STEP);
    expect(archer.xp).toBe(ALMOST_RANKED + 35);
    expect(archer.maxHp).toBe(115);
  });

  it('a shooter killed while its arrow is in the air is not promoted, and is not healed back to life', () => {
    const { w, a, b, archer, foe } = archerVsFoe(100000);
    stepUntilFired(w, a, b, foe);
    archer.hp = 0; // something else kills the archer mid-flight
    while (pendingHitHp(w.effects).has(foe.id)) w.stepRealtime(STEP);
    for (let i = 0; i < 10; i++) w.stepRealtime(STEP);
    expect(archer.xp).toBe(ALMOST_RANKED);
    expect(archer.hp).toBeLessThanOrEqual(0);
    expect(w.units).not.toContain(archer);
  });

  it('a save made while the arrow is in the air does not lose the XP', () => {
    const { w, a, b, archer, foe } = archerVsFoe(3, { raider: true });
    stepUntilFired(w, a, b, foe);
    expect(archer.xp).toBe(ALMOST_RANKED);
    w.serialize(); // flushes what was waiting on the shot, like it does for a bounty
    expect(archer.xp).toBe(ALMOST_RANKED + 35);
    expect(archer.maxHp).toBe(115);
  });

  it('a context that cannot run things later still pays at once, as it always did', () => {
    const { w, a, b, archer, foe } = archerVsFoe(3, { raider: true });
    (w as unknown as { runLater?: unknown }).runLater = undefined;
    for (let i = 0; i < 120 && archer.xp === ALMOST_RANKED; i++) {
      declareWar(a, b);
      w.stepRealtime(STEP);
    }
    expect(archer.xp).toBe(ALMOST_RANKED + 35);
    expect(pendingHitHp(w.effects).has(foe.id)).toBe(true); // paid with the arrow still flying: the old behaviour
  });
});

describe('a shot at a building: the siege crew is promoted when the shell lands', () => {
  it('XP waits for the shell', () => {
    const w = new WorldState('living_pantheon', 777);
    const a = w.getChosenCiv();
    const b = w.civs.find((c) => c.isAlive && c.id !== a.id)!;
    arena(w, 110, 110);
    const house: Tile = w.tiles[110][113];
    house.structure = 'house';
    house.ownerCivId = b.id;
    house.buildProgress = 100;
    house.hp = 100000;
    house.maxHp = 100000;
    const siege = spawn(w, a, 'siege', 110, 110, {
      hp: 100,
      maxHp: 100,
      xp: 30, // +16 for a non-lethal shell reaches rank 1 (40)
      orderType: 'attack_tile',
      orderX: 113.5,
      orderY: 110.5,
    });
    const key = tileKey(113, 110);
    let fired = false;
    for (let i = 0; i < 200 && !fired; i++) {
      declareWar(a, b);
      w.stepRealtime(STEP);
      fired = pendingBuildingHits(w.effects).has(key);
    }
    expect(fired).toBe(true);
    let framesInAir = 0;
    while (pendingBuildingHits(w.effects).has(key)) {
      expect(siege.xp).toBe(30);
      expect(siege.maxHp).toBe(100);
      framesInAir++;
      w.stepRealtime(STEP);
    }
    expect(framesInAir).toBeGreaterThan(0);
    expect(siege.xp).toBe(46);
    expect(getUnitVeterancyRank(siege.xp ?? 0)).toBe(1);
    expect(siege.maxHp).toBe(115);
  });
});

describe('a blow that hits at once still pays at once', () => {
  it('a sword blow promotes the soldier on the step it is struck', () => {
    const w = new WorldState('living_pantheon', 777);
    const a = w.getChosenCiv();
    const b = w.civs.find((c) => c.isAlive && c.id !== a.id)!;
    arena(w, 110, 110);
    const soldier = spawn(w, a, 'soldier', 110, 110, { hp: 100, maxHp: 100, xp: ALMOST_RANKED });
    const foe = spawn(w, b, 'soldier', 111, 110, { hp: 100000, maxHp: 100000, attack: 0 });
    for (let i = 0; i < 100 && foe.hp === 100000; i++) {
      declareWar(a, b);
      w.stepRealtime(STEP);
    }
    expect(foe.hp).toBeLessThan(100000); // the blow landed
    expect(soldier.xp).toBeGreaterThan(ALMOST_RANKED); // and the XP came with it
    expect(getUnitVeterancyRank(soldier.xp ?? 0)).toBe(1);
  });
});

describe('the XP of a slow shell does not hold back a faster result queued after it', () => {
  it('a kill is still paid on the step its body goes while a siege shell is in the air', () => {
    const w = new WorldState('living_pantheon', 777);
    const a = w.getChosenCiv();
    const b = w.civs.find((c) => c.isAlive && c.id !== a.id)!;
    arena(w, 110, 110);
    const house: Tile = w.tiles[110][115];
    house.structure = 'house';
    house.ownerCivId = b.id;
    house.buildProgress = 100;
    house.hp = 100000;
    house.maxHp = 100000;
    spawn(w, a, 'siege', 110, 110, { hp: 100, maxHp: 100, orderType: 'attack_tile', orderX: 115.5, orderY: 110.5 });
    const shell = tileKey(115, 110);
    let guard = 0;
    while (!pendingBuildingHits(w.effects).has(shell)) {
      declareWar(a, b);
      w.stepRealtime(STEP);
      if (++guard > 300) throw new Error('the siege crew never fired');
    }
    // The slow shell (its XP waits about 0.4 s) is in the air. Now a raider is killed by an arrow that lands in 0.2 s: its
    // bounty is queued behind the shell's XP, and must not wait for it.
    const raider = spawn(w, b, 'soldier', 104, 104, { hp: -5, maxHp: 100, isRaider: true });
    const arrow = {
      type: 'projectile',
      projectileKind: 'arrow',
      x: raider.x - 4,
      y: raider.y,
      x2: raider.x,
      y2: raider.y,
      maxTimer: 0.5,
      timer: 0.5 * (1 - flightEnd({ type: 'projectile', projectileKind: 'arrow', x2: raider.x, maxTimer: 0.5 })) + 0.2,
      color: '#fff',
      battle: true,
      hit: { unitId: raider.id, hp: 20 },
    } as const;
    w.spawnEffect(arrow as never);
    w.faith = 0;
    const goldBefore = a.gold;
    w.stepRealtime(STEP); // the sim collects the casualty and queues its bounty
    expect(w.dyingUnits).toContain(raider);
    guard = 0;
    while (w.dyingUnits.includes(raider)) {
      expect(a.gold).toBe(goldBefore);
      w.stepRealtime(STEP);
      if (++guard > 100) throw new Error('the body never went');
    }
    expect(pendingBuildingHits(w.effects).has(shell)).toBe(true); // the shell is still flying when the body goes
    expect(a.gold - goldBefore).toBe(8); // paid on the step the body went, not held behind the shell's XP
  });
});

describe('the independent lane of the deferred queue', () => {
  it('delivers on its own clock: not held behind a slower ordered result, and the ordered ones keep their order', () => {
    const w = new WorldState('living_pantheon', 777);
    const log: string[] = [];
    w.runLater(5, () => log.push('slow'));
    w.runLater(0.1, () => log.push('ordered-quick'));
    w.runLater(0.1, () => log.push('xp'), { independent: true });
    w.stepDeferredResults(0.2);
    expect(log).toEqual(['xp']); // the ordered quick one still waits behind the slow one at the head, as it always did
    w.stepDeferredResults(0.2);
    expect(log).toEqual(['xp']); // and the independent one is not delivered twice
  });

  it('a save flushes both lanes, so no award is lost', () => {
    const w = new WorldState('living_pantheon', 777);
    const log: string[] = [];
    w.runLater(5, () => log.push('ordered'));
    w.runLater(5, () => log.push('xp'), { independent: true });
    w.serialize();
    expect(log.sort()).toEqual(['ordered', 'xp']);
    w.stepDeferredResults(10);
    expect(log).toHaveLength(2); // nothing left to deliver twice
  });
});
