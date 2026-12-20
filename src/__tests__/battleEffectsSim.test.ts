import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import type { Civilization, UnitAgent, UnitRole, VisualEffect } from '../types.ts';
import { LANDING_SEC, hasStarted } from '../sim/war/shotTiming.ts';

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
