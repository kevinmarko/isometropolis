import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import type { Civilization, UnitAgent, UnitRole, VisualEffect } from '../types.ts';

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
function fightEffects(role: UnitRole, gap = 3, seed = 777): VisualEffect[] {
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
    for (const fx of w.effects) seen.set(fx.id, { ...fx });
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
