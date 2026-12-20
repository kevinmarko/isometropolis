import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { getBlueprintScanCountForTests, stepUnitsRealtime } from '../sim/units.ts';
import type { UnitAgent } from '../types.ts';

const FRAME = 1 / 60;

/** One living civ, no AI building, no other units, and no unfinished tile anywhere on the map. */
function createIdleBuilderWorld(seed: number): WorldState {
  const w = new WorldState('living_pantheon', seed);
  for (const c of w.civs) {
    c.autoBuild = false;
    if (c.id !== w.chosenCivId) c.isAlive = false;
  }
  w.units = [];
  w.weather = [];
  const civ = w.getChosenCiv();
  for (const row of w.tiles) {
    for (const t of row) {
      if (t.structure !== 'none' && t.buildProgress < 100) t.structure = 'none';
    }
  }
  for (let y = 20; y < 44; y++) {
    for (let x = 16; x < 40; x++) {
      const t = w.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.structure = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.ownerCivId = civ.id;
      t.buildProgress = 0;
      t.onFire = 0;
    }
  }
  const hall = w.tiles[30][25];
  hall.structure = 'town_hall';
  hall.buildProgress = 100;
  civ.capital = { x: 25, y: 30 };
  civ.cities = [{ x: 25, y: 30 }];
  for (let i = 0; i < 3; i++) {
    w.spawnUnit({
      role: 'builder',
      civId: civ.id,
      x: 25.5 + i,
      y: 31.5,
      tx: 25.5 + i,
      ty: 31.5,
      state: 'idle',
      homeX: 25,
      homeY: 31,
      carryType: 'none',
      carryAmount: 0,
      hp: 50,
      maxHp: 50,
      attack: 4,
      cooldown: 0,
      era: civ.era,
      animPhase: 0,
      stateTimer: 0,
    });
  }
  return w;
}

function builders(w: WorldState): UnitAgent[] {
  return w.units.filter((u) => u.role === 'builder');
}

describe('idle builder blueprint scan', () => {
  it('does not search the map every frame for every builder when nothing is unfinished', () => {
    const w = createIdleBuilderWorld(7101);
    const frames = 600;
    const before = getBlueprintScanCountForTests();
    for (let i = 0; i < frames; i++) stepUnitsRealtime(w, FRAME);
    const scans = getBlueprintScanCountForTests() - before;
    expect(builders(w)).toHaveLength(3);
    expect(builders(w).every((u) => u.state === 'idle')).toBe(true);
    // Unthrottled this was 3 builders x 600 frames = 1800 searches. Each builder's miss is now held 0.15-0.24 s
    // (>= 9 frames), and builders whose holds end on the same frame share one search: at most 3 x 600 / 9 = 200.
    expect(scans).toBeGreaterThan(0);
    expect(scans).toBeLessThanOrEqual((3 * frames) / 9);
  });

  it('idle builders still walk to and progress a blueprint near the capital', () => {
    const w = createIdleBuilderWorld(7102);
    // Let the builders settle into their held, empty-handed idle first.
    for (let i = 0; i < 60; i++) stepUnitsRealtime(w, FRAME);

    const site = w.tiles[34][29];
    site.structure = 'house';
    site.ownerCivId = w.getChosenCiv().id;
    site.buildProgress = 10;
    w.markTileDirty(29, 34);

    // Placement wakes the held builders at once: the very next frame they set off.
    stepUnitsRealtime(w, FRAME);
    const movers = builders(w).filter((u) => u.state === 'move');
    expect(movers.length).toBe(3);
    for (const u of movers) {
      expect(u.tx).toBeCloseTo(29.5, 6);
      expect(u.ty).toBeCloseTo(34.5, 6);
    }

    let frames = 0;
    while (site.buildProgress <= 10 && frames < 60 * 20) {
      stepUnitsRealtime(w, FRAME);
      frames++;
    }
    expect(site.buildProgress).toBeGreaterThan(10);
    expect(builders(w).some((u) => u.state === 'work')).toBe(true);
  });

  it('a builder does not reuse a shared result that another builder finished earlier in the same step', () => {
    const w = createIdleBuilderWorld(7103);
    const civ = w.getChosenCiv();
    const near = w.tiles[31][27];
    near.structure = 'house';
    near.ownerCivId = civ.id;
    near.buildProgress = 99.999;
    const far = w.tiles[38][33];
    far.structure = 'house';
    far.ownerCivId = civ.id;
    far.buildProgress = 50;
    w.markTileDirty(27, 31);
    w.markTileDirty(33, 38);
    // Unit order: idle A (fills the civ's shared result with `near`), working B (finishes `near`), idle C.
    const [a, b, c] = builders(w);
    b.state = 'work';
    b.x = b.tx = 27.5;
    b.y = b.ty = 31.5;
    stepUnitsRealtime(w, FRAME);
    expect(near.buildProgress).toBeGreaterThanOrEqual(100);
    expect([a.tx, a.ty]).toEqual([27.5, 31.5]);
    expect([c.tx, c.ty]).toEqual([33.5, 38.5]);
  });
});
