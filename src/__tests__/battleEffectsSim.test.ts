import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import type { Civilization, UnitAgent, UnitRole, VisualEffect } from '../types.ts';
import { LANDING_SEC, hasStarted } from '../sim/war/shotTiming.ts';
import { pendingHitHp, shownHp, stillDying } from '../render3d/fx/battleFxLogic.ts';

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
    orderType: 'hold',
    ...extra,
  } as Omit<UnitAgent, 'id'>);
}

/** Runs one attacker against a holding soldier `gap` tiles away and returns every effect seen. */
function fightEffects(role: UnitRole, gap = 3, seed = 777, firstSeenOnly = false): VisualEffect[] {
  const w = new WorldState('living_pantheon', seed);
  const a = w.getChosenCiv();
  const b = w.civs.find((c) => c.isAlive && c.id !== a.id)!;
  arena(w, 110, 110);
  const shooter = spawn(w, a, role, 110, 110);
  spawn(w, b, 'soldier', 110 + gap, 110);
  const seen = new Map<number, VisualEffect>();
  for (let i = 0; i < 12; i++) {
    declareWar(a, b);
    shooter.hp = shooter.maxHp;
    w.stepRealtime(0.1);
    // by default the LAST copy of each effect (how it ended); `firstSeenOnly` keeps how it looked as it was spawned
    for (const fx of w.effects) if (!firstSeenOnly || !seen.has(fx.id)) seen.set(fx.id, { ...fx });
  }
  return [...seen.values()];
}

describe('battle effects spawned by combat (3D battle layers read these)', () => {
  it('an archer fires arrows in a volley of three, all flagged as battle effects', () => {
    const projectiles = fightEffects('archer').filter((f) => f.type === 'projectile');
    expect(projectiles.length).toBeGreaterThanOrEqual(3);
    expect(projectiles.length % 3).toBe(0);
    for (const p of projectiles) {
      expect(p.projectileKind).toBe('arrow');
      expect(p.battle).toBe(true);
    }
  });

  it('the three arrows of a volley land within a quarter tile of each other and not on the same point', () => {
    const projectiles = fightEffects('archer').filter((f) => f.type === 'projectile').slice(0, 3);
    expect(projectiles).toHaveLength(3);
    const xs = projectiles.map((p) => p.x2!);
    const ys = projectiles.map((p) => p.y2!);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(0.5);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(0.5);
    expect(new Set(projectiles.map((p) => `${p.x2},${p.y2}`)).size).toBeGreaterThan(1);
  });

  it('a mage casts a spell and a siege engine throws a stone or a shell', () => {
    const spell = fightEffects('mage').filter((f) => f.type === 'projectile');
    expect(spell.length).toBeGreaterThan(0);
    expect(spell.every((p) => p.projectileKind === 'spell' && p.battle === true)).toBe(true);
    const siege = fightEffects('siege').filter((f) => f.type === 'projectile');
    expect(siege.length).toBeGreaterThan(0);
    expect(siege.every((p) => p.projectileKind === 'stone' || p.projectileKind === 'shell')).toBe(true);
  });

  it('every shot lives its flight PLUS its landing time, so the dust plays after it arrives (not while it is still flying)', () => {
    const archer = fightEffects('archer').filter((f) => f.type === 'projectile');
    expect(archer.length).toBeGreaterThan(0);
    for (const p of archer) expect(p.maxTimer).toBeGreaterThan(LANDING_SEC.arrow); // it flies for a while first
    // siege: a 0.42 s flight, then the landing of whatever it throws
    const siege = fightEffects('siege').filter((f) => f.type === 'projectile');
    expect(siege.length).toBeGreaterThan(0);
    for (const p of siege) {
      expect(p.maxTimer).toBeCloseTo(0.42 + LANDING_SEC[p.projectileKind as 'stone' | 'shell'], 9);
    }
  });

  it("a siege shot's shockwave waits for the shell: it is spawned not-yet-begun and starts when the shell lands", () => {
    const fx = fightEffects('siege', 3, 777, true);
    const shell = fx.find((f) => f.type === 'projectile');
    const wave = fx.find((f) => f.type === 'shockwave');
    expect(shell).toBeDefined();
    expect(wave).toBeDefined();
    // First seen after the 0.1 s step it was spawned in, so it has lost at most that much of its wait.
    expect(hasStarted(wave!)).toBe(false);
    const delay = wave!.timer - wave!.maxTimer;
    expect(delay).toBeGreaterThan(0.3);
    expect(delay).toBeLessThanOrEqual(0.42 + 1e-9);
    // and it is never simply there during the flight: a wave that began this early would ring under a shell in the air
    expect(wave!.maxTimer).toBeCloseTo(0.38, 9);
  });

  it('melee hits flag their sparks as battle effects', () => {
    const fx = fightEffects('soldier', 1).filter((f) => f.type === 'spark');
    expect(fx.length).toBeGreaterThan(0);
    expect(fx.every((f) => f.battle === true)).toBe(true);
  });

  it('keeps at most 160 live effects and drops the oldest first', () => {
    const w = new WorldState('living_pantheon', 5);
    for (let i = 0; i < 500; i++) w.spawnEffect({ type: 'spark', x: i, y: 0, timer: 5, maxTimer: 5 });
    expect(w.effects).toHaveLength(160);
    expect(w.effects[0].x).toBe(340);
    expect(w.effects[159].x).toBe(499);
  });
});

/**
 * Runs one attacker against a holding soldier `gap` tiles away until the attacker's first hit, and returns the world,
 * the target, what the hit took off it and the effects that hit spawned.
 */
function firstHit(role: UnitRole, gap = 3, shooterExtra: Partial<UnitAgent> = {}, prepare?: (w: WorldState) => void) {
  const w = new WorldState('living_pantheon', 777);
  const a = w.getChosenCiv();
  const b = w.civs.find((c) => c.isAlive && c.id !== a.id)!;
  arena(w, 110, 110);
  prepare?.(w);
  const shooter = spawn(w, a, role, 110, 110, shooterExtra);
  const foe = spawn(w, b, 'soldier', 110 + gap, 110);
  for (let i = 0; i < 12; i++) {
    declareWar(a, b);
    shooter.hp = shooter.maxHp;
    const before = foe.hp;
    const known = new Set(w.effects.map((e) => e.id));
    w.stepRealtime(0.1);
    const spawned = w.effects.filter((e) => !known.has(e.id));
    if (foe.hp < before) return { w, foe, lost: before - foe.hp, spawned };
  }
  throw new Error(`${role} never hit the soldier`);
}

describe('a shot carries its hit, so the health bar can wait for it to land', () => {
  // The sim takes hit points off when a shot is FIRED; a bar that reads them directly would drop up to ~0.4 s early.
  for (const role of ['archer', 'ranger', 'mage', 'siege', 'airship'] as const) {
    it(`${role}: the shot is tagged with the target and exactly the hit points the hit took off`, () => {
      const { foe, lost, spawned } = firstHit(role);
      expect(lost).toBeGreaterThan(0);
      const carriers = spawned.filter((e) => e.hit);
      expect(carriers).toHaveLength(1); // one hit, one record, however many arrows the volley has
      expect(carriers[0].type).toBe('projectile');
      // `lost` is the net change: a combat unit also regenerates 1.4 hp/s, so the hit (a whole number) is `lost` rounded
      expect(carriers[0].hit).toEqual({ unitId: foe.id, hp: Math.round(lost) });
    });

    it(`${role}: the bar stays full while the shot is in the air and catches up when it lands`, () => {
      const { w, foe, lost } = firstHit(role);
      expect(lost).toBeGreaterThan(0);
      // just fired: the sim already took the hit off, the bar has not
      expect(foe.hp).toBeLessThan(foe.maxHp);
      expect(shownHp(foe.hp, foe.maxHp, pendingHitHp(w.effects).get(foe.id))).toBe(foe.maxHp);
      // after the flight (the longest is a siege shell's 0.42 s) the shot has landed and the bar shows the truth
      for (let i = 0; i < 6; i++) w.stepRealtime(0.1);
      expect(pendingHitHp(w.effects).get(foe.id)).toBeUndefined();
      const shown = shownHp(foe.hp, foe.maxHp, pendingHitHp(w.effects).get(foe.id));
      expect(shown).toBe(foe.hp);
      expect(shown).toBeLessThan(foe.maxHp);
    });
  }

  it('a warship at sea: its cannonball holds the hit back too', () => {
    const { w, foe, lost, spawned } = firstHit('warship', 3, {}, (world) => {
      world.tiles[110][110].terrain = 'water'; // the ship floats; its target stands on the grass beside it
      world.tiles[110][110].elevation = 0;
    });
    const carriers = spawned.filter((e) => e.hit);
    expect(carriers).toHaveLength(1);
    expect(carriers[0].projectileKind).toBe('cannonball');
    expect(carriers[0].hit).toEqual({ unitId: foe.id, hp: Math.round(lost) });
    expect(pendingHitHp(w.effects).get(foe.id)).toBe(Math.round(lost));
  });

  it('a raider archer (a different branch of the sim) holds its hit back too', () => {
    const { w, foe, lost, spawned } = firstHit('archer', 3, { isRaider: true });
    expect(spawned.filter((e) => e.type === 'projectile')).toHaveLength(1); // a raider throws one shot, not a volley of three
    const carriers = spawned.filter((e) => e.hit);
    expect(carriers).toHaveLength(1);
    expect(carriers[0].type).toBe('projectile');
    expect(carriers[0].hit).toEqual({ unitId: foe.id, hp: Math.round(lost) });
    expect(pendingHitHp(w.effects).get(foe.id)).toBe(Math.round(lost));
  });

  it('a citadel volley at an enemy holds its hit back until the shot lands', () => {
    const w = new WorldState('living_pantheon', 777);
    const a = w.getChosenCiv();
    const b = w.civs.find((c) => c.isAlive && c.id !== a.id)!;
    arena(w, 110, 110);
    const fort = w.tiles[110][110];
    fort.structure = 'citadel';
    fort.buildProgress = 100;
    fort.ownerCivId = a.id;
    const foe = spawn(w, b, 'soldier', 113, 110);
    let hit: VisualEffect | undefined;
    let lost = 0;
    for (let i = 0; i < 200 && !hit; i++) {
      declareWar(a, b);
      const before = foe.hp;
      const known = new Set(w.effects.map((e) => e.id));
      w.stepRealtime(0.1);
      hit = w.effects.find((e) => !known.has(e.id) && e.hit);
      lost = before - foe.hp;
    }
    expect(hit).toBeDefined(); // the volley is random (about one step in five), 200 steps is plenty
    expect(hit!.type).toBe('projectile');
    expect(hit!.hit).toEqual({ unitId: foe.id, hp: Math.round(lost) });
    expect(pendingHitHp(w.effects).get(foe.id)).toBe(Math.round(lost));
  });

  it('an archer volley of three arrows holds its hit back once, not three times', () => {
    const { w, foe, lost, spawned } = firstHit('archer');
    expect(spawned.filter((e) => e.type === 'projectile')).toHaveLength(3);
    expect(pendingHitHp(w.effects).get(foe.id)).toBe(Math.round(lost));
  });

  it('a melee hit has nothing in the air, so its bar drops with the spark', () => {
    const { w, foe, spawned } = firstHit('soldier', 1);
    expect(spawned.some((e) => e.hit)).toBe(false);
    expect(pendingHitHp(w.effects).get(foe.id)).toBeUndefined();
  });
});

/**
 * Runs one attacker against a nearly dead soldier `gap` tiles away until the attacker's first hit kills it, and returns
 * the world and the casualty (and the attacker's civ with its gold from before the kill, for the pay-out checks).
 */
function killedByShot(
  role: UnitRole,
  gap = 3,
  shooterExtra: Partial<UnitAgent> = {},
  victimExtra: Partial<UnitAgent> = {},
  prepare?: (w: WorldState) => void
) {
  const w = new WorldState('living_pantheon', 777);
  const a = w.getChosenCiv();
  const b = w.civs.find((c) => c.isAlive && c.id !== a.id)!;
  arena(w, 110, 110);
  prepare?.(w);
  const shooter = spawn(w, a, role, 110, 110, shooterExtra);
  const foe = spawn(w, b, 'soldier', 110 + gap, 110, { hp: 3, maxHp: 100, ...victimExtra });
  const goldBefore = a.gold;
  for (let i = 0; i < 12; i++) {
    declareWar(a, b);
    shooter.hp = shooter.maxHp;
    w.stepRealtime(0.1);
    if (!w.units.includes(foe)) return { w, a, foe, goldBefore };
  }
  throw new Error(`${role} never killed the soldier`);
}

describe('a unit killed by a shot stays on screen until the shot lands', () => {
  // The sim removes a casualty in the same step the lethal shot is FIRED; the arrow then flies for up to ~0.4 s, so
  // without a hold the unit used to vanish before anything reached it.
  for (const role of ['archer', 'ranger', 'mage', 'siege'] as const) {
    it(`${role}: the casualty leaves the sim at once but is drawn until its shot touches down`, () => {
      const { w, foe } = killedByShot(role);
      expect(foe.hp).toBeLessThanOrEqual(0);
      expect(w.units).not.toContain(foe); // the sim is done with it: nobody targets it, it counts for no population
      expect(w.dyingUnits).toContain(foe);

      // the bar shows what it had before the lethal shot (3, plus a hair of regeneration), not an empty or negative bar
      const held = pendingHitHp(w.effects);
      expect(stillDying(foe, held)).toBe(true);
      const shown = shownHp(foe.hp, foe.maxHp, held.get(foe.id));
      expect(shown).toBeGreaterThan(2);
      expect(shown).toBeLessThan(6);

      // it stays for exactly as long as the shot is in the air, then goes on the next step
      let frames = 0;
      while (pendingHitHp(w.effects).has(foe.id)) {
        expect(w.dyingUnits).toContain(foe);
        w.stepRealtime(0.02);
        if (++frames > 100) throw new Error('the shot never landed');
      }
      expect(frames).toBeGreaterThan(0); // it really was in the air for a while
      w.stepRealtime(0.02);
      expect(w.dyingUnits).not.toContain(foe);
    });
  }

  it('a melee kill has nothing in the air, so the casualty is gone at once', () => {
    const { w, foe } = killedByShot('soldier', 1);
    expect(w.units).not.toContain(foe);
    expect(w.dyingUnits).not.toContain(foe);
  });

  it('the kill pays out when the shot lands, not when it is fired', () => {
    // a dead raider is worth 8 gold to the civ that killed it; the body is on screen until the arrow arrives, so the
    // gold arrives with it (`unitDeathPayoutTiming.test.ts` covers the bosses, the leaders and the edge cases)
    const { w, a, foe, goldBefore } = killedByShot('archer', 3, {}, { isRaider: true });
    expect(w.dyingUnits).toContain(foe);
    expect(a.gold).toBe(goldBefore); // nothing yet: the arrow is still in the air
    for (let i = 0; i < 6; i++) w.stepRealtime(0.1);
    expect(w.dyingUnits).not.toContain(foe);
    expect(a.gold - goldBefore).toBe(8); // landing paid it, once
  });

  it('a casualty is not saved: a reloaded world starts with nobody dying', () => {
    const { w } = killedByShot('archer');
    expect(w.dyingUnits.length).toBeGreaterThan(0);
    const reloaded = WorldState.deserialize(w.serialize());
    expect(reloaded.dyingUnits).toEqual([]);
  });
});
