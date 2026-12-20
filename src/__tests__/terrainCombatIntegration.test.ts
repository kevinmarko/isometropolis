import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { chokepointScore } from '../sim/war/chokepoints.ts';
import type { Civilization, ElevationLevel, Tile, UnitAgent, UnitRole } from '../types.ts';

/** A quiet 30x30 box of bare land far from any city, with every tile at `elevation` 1, owned by nobody. */
function arena(w: WorldState, cx: number, cy: number): void {
  for (let y = cy - 15; y <= cy + 15; y++) {
    for (let x = cx - 15; x <= cx + 15; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = null;
      t.resourceNode = 'none';
      t.onFire = 0;
    }
  }
}

function raise(t: Tile, e: ElevationLevel): void {
  t.elevation = e;
  t.terrain = e >= 2 ? 'hill' : 'grass';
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
    attack: 30,
    cooldown: 0,
    era: civ.era,
    animPhase: 0,
    stateTimer: 0.2,
    orderType: 'hold',
    ...extra,
  } as Omit<UnitAgent, 'id'>);
}

/** One archer duel: the attacker stands `gap` tiles from a holding soldier. Returns the HP the soldier lost. */
function duel(opts: { attackerElevation: ElevationLevel; gap: number; targetForest?: boolean; role?: UnitRole }): number {
  const w = new WorldState('living_pantheon', 5150);
  const a = w.getChosenCiv();
  const b = w.civs.find((c) => c.isAlive && c.id !== a.id)!;
  const cx = 110;
  const cy = 110;
  arena(w, cx, cy);
  raise(w.tiles[cy][cx], opts.attackerElevation);
  const tx = cx + opts.gap;
  if (opts.targetForest) w.tiles[cy][tx].terrain = 'forest';
  const archer = spawn(w, a, opts.role ?? 'archer', cx, cy);
  const target = spawn(w, b, 'soldier', tx, cy);
  const startHp = target.hp;
  for (let i = 0; i < 40; i++) {
    declareWar(a, b);
    archer.hp = archer.maxHp;
    w.stepRealtime(0.25);
  }
  return startHp - target.hp;
}

describe('terrain combat wired into battles', () => {
  it('an archer on high ground hurts a target more than the same archer on flat ground', () => {
    const flat = duel({ attackerElevation: 1, gap: 3 });
    const high = duel({ attackerElevation: 2, gap: 3 });
    expect(flat).toBeGreaterThan(0);
    expect(high).toBeGreaterThan(flat);
  });

  it('high ground reaches targets that flat ground cannot', () => {
    const flat = duel({ attackerElevation: 1, gap: 5 }); // base archer range is 4.2 tiles
    const high = duel({ attackerElevation: 2, gap: 5 }); // one level up adds 1 tile
    expect(flat).toBe(0);
    expect(high).toBeGreaterThan(0);
  });

  it('a target standing in forest takes less damage from archers', () => {
    const open = duel({ attackerElevation: 1, gap: 3 });
    const covered = duel({ attackerElevation: 1, gap: 3, targetForest: true });
    expect(covered).toBeGreaterThan(0);
    expect(covered).toBeLessThan(open);
  });

  it('a soldier marching through forest is slower than on open ground', () => {
    const run = (forest: boolean): number => {
      const w = new WorldState('living_pantheon', 5150);
      const a = w.getChosenCiv();
      arena(w, 110, 110);
      if (forest) for (let x = 111; x <= 125; x++) w.tiles[110][x].terrain = 'forest';
      const s = spawn(w, a, 'cavalry', 110, 110, { orderType: 'move', orderX: 125.5, orderY: 110.5 });
      for (let i = 0; i < 12; i++) w.stepRealtime(0.25);
      return s.x - 110.5;
    };
    const open = run(false);
    const woods = run(true);
    expect(open).toBeGreaterThan(0.5);
    expect(woods).toBeLessThan(open);
  });

  it('a narrow pass defended under a hold order takes less damage than open ground', () => {
    const run = (narrow: boolean): number => {
      const w = new WorldState('living_pantheon', 5150);
      const a = w.getChosenCiv();
      const b = w.civs.find((c) => c.isAlive && c.id !== a.id)!;
      arena(w, 110, 110);
      if (narrow) {
        // Water on both sides of the defender's tile leaves a 1-wide land pass.
        for (let x = 112; x <= 114; x++) {
          for (const y of [109, 111]) {
            w.tiles[y][x].terrain = 'water';
            w.tiles[y][x].elevation = 0;
          }
        }
        w.markAllRenderDirty();
      }
      const attacker = spawn(w, a, 'soldier', 111, 110, { orderType: 'attack_unit' });
      const defender = spawn(w, b, 'soldier', 113, 110);
      attacker.orderTargetId = defender.id;
      expect(chokepointScore(w, 113, 110) >= 0.6).toBe(narrow);
      const startHp = defender.hp;
      let lost = 0;
      for (let i = 0; i < 40; i++) {
        declareWar(a, b);
        attacker.hp = attacker.maxHp;
        // Count damage step by step and heal back: a defender that hits back ranks up, and a rank-up heals it.
        w.stepRealtime(0.25);
        lost += Math.max(0, startHp - defender.hp);
        defender.hp = startHp;
      }
      return lost;
    };
    const open = run(false);
    const pass = run(true);
    expect(open).toBeGreaterThan(0);
    expect(pass).toBeGreaterThan(0);
    expect(pass).toBeLessThan(open);
  });
});
