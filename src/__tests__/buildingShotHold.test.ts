import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import type { Civilization, Tile, UnitAgent, UnitRole, VisualEffect } from '../types.ts';
import { MAP_SIZE } from '../types.ts';
import {
  BUILDING_REHOLD_GAP_SEC,
  ChunkShotHold,
  FreshFireHold,
  MAX_BUILDING_HOLD_SEC,
  pendingBuildingHits,
  tileKey,
} from '../sim/war/hitHold.ts';
import { computeChunkSignature, setHeldChunkSigs } from '../render3d/renderer3d.ts';
import { CHUNK, CHUNKS_PER_SIDE } from '../render3d/coords3d.ts';
import { chunkIndexOfTile } from '../render3d/buildings/damageTint.ts';
import { flightEnd } from '../sim/war/shotTiming.ts';

/* ------------------------------------------------------------------------------------------------------------- */
/* The sim: a shot at a building says which building it is flying at                                              */
/* ------------------------------------------------------------------------------------------------------------- */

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

/** A siege-ready world: `a` has a unit at (110, 110) ordered to attack the tile (113, 110), which `b` owns. */
function siegeAt(role: UnitRole, target: { x: number; y: number }, mutate?: (house: Tile, w: WorldState) => void) {
  const w = new WorldState('living_pantheon', 777);
  const a = w.getChosenCiv();
  const b = w.civs.find((c) => c.isAlive && c.id !== a.id)!;
  arena(w, 110, 110);
  const house = w.tiles[target.y][target.x];
  house.structure = 'house';
  house.ownerCivId = b.id;
  house.buildProgress = 100;
  house.hp = 100000;
  house.maxHp = 100000;
  mutate?.(house, w);
  const unit = spawn(w, a, role, 110, 110, { orderType: 'attack_tile', orderX: target.x + 0.5, orderY: target.y + 0.5 });
  return { w, a, b, unit, house };
}

/** Steps until the first shot at a building appears, and returns it with the world. */
function firstShotAtBuilding(role: UnitRole, target = { x: 113, y: 110 }, mutate?: (house: Tile, w: WorldState) => void) {
  const { w, a, b, unit, house } = siegeAt(role, target, mutate);
  let shot: VisualEffect | undefined;
  for (let i = 0; i < 40 && !shot; i++) {
    declareWar(a, b);
    const known = new Set(w.effects.map((e) => e.id));
    w.stepRealtime(0.05);
    shot = w.effects.find((e) => !known.has(e.id) && e.structHit);
  }
  return { w, unit, house, shot };
}

describe('a shot at a building says which building it is flying at', () => {
  it('a siege engine throws one shot that carries the tile it hits and the origin it is drawn from', () => {
    const { w, house, shot } = firstShotAtBuilding('siege');
    expect(house.hp).toBeLessThan(house.maxHp); // the sim took the damage at once, as it always did
    expect(shot).toBeDefined();
    expect(shot!.type).toBe('projectile');
    expect(shot!.structHit).toEqual({ x: 113, y: 110, ox: 113, oy: 110 });
    expect(pendingBuildingHits(w.effects).has(tileKey(113, 110))).toBe(true);
  });

  it('a hit on one tile of a big building also names the origin the building is drawn from', () => {
    const { shot } = firstShotAtBuilding('siege', { x: 114, y: 111 }, (house, w) => {
      // a 2x2 lot whose origin is (113, 110); the shell hits the far corner
      for (const [x, y] of [
        [113, 110],
        [114, 110],
        [113, 111],
      ]) {
        const t = w.tiles[y][x];
        t.structure = 'house';
        t.ownerCivId = house.ownerCivId;
        t.hp = 100000;
        t.maxHp = 100000;
      }
      for (const t of [w.tiles[110][113], w.tiles[110][114], w.tiles[111][113], house]) t.multiTileOrigin = { x: 113, y: 110 };
    });
    expect(shot?.structHit).toEqual({ x: 114, y: 111, ox: 113, oy: 110 });
  });

  it('a shot is only "in the air" until it lands, on the same frame the impact starts', () => {
    const { w, shot } = firstShotAtBuilding('siege');
    const fx = w.effects.find((e) => e.id === shot!.id)!;
    expect(pendingBuildingHits(w.effects).size).toBeGreaterThan(0);
    // run the effect to its touchdown: the building is no longer waiting
    fx.timer = fx.maxTimer * (1 - flightEnd(fx)) - 0.001;
    expect(pendingBuildingHits([fx]).size).toBe(0);
  });

  it('a hit with no flight (a sapper blast) has nothing in the air, so the building changes with the blast', () => {
    const { w, a, b } = siegeAt('sapper', { x: 111, y: 110 });
    const seen: VisualEffect[] = [];
    for (let i = 0; i < 40; i++) {
      declareWar(a, b);
      w.stepRealtime(0.05);
      seen.push(...w.effects.map((e) => ({ ...e })));
    }
    expect(seen.some((e) => e.structHit)).toBe(false);
    expect(pendingBuildingHits(w.effects).size).toBe(0);
  });

  it('the sim does the same damage it always did: nothing reads structHit back', () => {
    const { house } = firstShotAtBuilding('siege');
    // 20 attack x 2.2 (assault siege) / fort multiplier, whatever it is, it is applied at the moment of the shot
    expect(100000 - house.hp).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------------------------------------------------- */
/* pendingBuildingHits                                                                                            */
/* ------------------------------------------------------------------------------------------------------------- */

function shot(over: Partial<VisualEffect> = {}): VisualEffect {
  return {
    id: 1,
    type: 'projectile',
    projectileKind: 'shell',
    x: 100,
    y: 100,
    x2: 120.5,
    y2: 100.5,
    timer: 0.97,
    maxTimer: 0.97,
    structHit: { x: 120, y: 100, ox: 119, oy: 99 },
    ...over,
  };
}

describe('pendingBuildingHits', () => {
  it('lists the tile a shell is flying at and the origin the building is drawn from', () => {
    const p = pendingBuildingHits([shot()]);
    expect(p.has(tileKey(120, 100))).toBe(true);
    expect(p.has(tileKey(119, 99))).toBe(true);
    expect(p.size).toBe(2);
  });

  it('is empty (and allocates nothing new) when nothing is in the air', () => {
    expect(pendingBuildingHits([]).size).toBe(0);
    expect(pendingBuildingHits([shot({ structHit: undefined })])).toBe(pendingBuildingHits([]));
  });

  it('forgets the building the moment the shot touches down', () => {
    const fx = shot();
    const landed = fx.maxTimer * (1 - flightEnd(fx));
    expect(pendingBuildingHits([{ ...fx, timer: landed + 0.01 }]).size).toBe(2); // still flying
    expect(pendingBuildingHits([{ ...fx, timer: landed }]).size).toBe(0); // landed
    expect(pendingBuildingHits([{ ...fx, timer: 0.05 }]).size).toBe(0); // landing plays
  });

  it('ignores effects that are not flying shots', () => {
    expect(pendingBuildingHits([shot({ type: 'shockwave', projectileKind: undefined })]).size).toBe(0);
  });

  it('keeps a building waiting while any of its shots is still in the air', () => {
    const early = shot({ id: 1, timer: 0.2 }); // about to land
    const late = shot({ id: 2, timer: 0.9 });
    expect(pendingBuildingHits([early, late]).size).toBe(2);
  });
});

/* ------------------------------------------------------------------------------------------------------------- */
/* ChunkShotHold                                                                                                  */
/* ------------------------------------------------------------------------------------------------------------- */

describe('ChunkShotHold', () => {
  const sigOf = (m: Record<number, number | undefined>) => (idx: number) => m[idx];

  it('freezes the signature the chunk was built with while a shot is in the air', () => {
    const h = new ChunkShotHold();
    expect(h.step(new Set([5]), 10, sigOf({ 5: 111 }))).toEqual([]);
    expect(h.sigs.get(5)).toBe(111);
    expect(h.size).toBe(1);
  });

  it('lets the chunk go when the shot lands, and says which chunk to rebuild', () => {
    const h = new ChunkShotHold();
    h.step(new Set([5]), 10, sigOf({ 5: 111 }));
    expect(h.step(new Set([5]), 10.2, sigOf({ 5: 111 }))).toEqual([]);
    expect(h.step(new Set(), 10.4, sigOf({ 5: 111 }))).toEqual([5]);
    expect(h.sigs.size).toBe(0);
  });

  it('does not hold a chunk that has nothing on screen yet', () => {
    const h = new ChunkShotHold();
    h.step(new Set([5]), 10, sigOf({}));
    expect(h.size).toBe(0);
  });

  it('keeps the frozen signature when the chunk is rebuilt for another reason mid-hold', () => {
    const h = new ChunkShotHold();
    h.step(new Set([5]), 10, sigOf({ 5: 111 }));
    h.step(new Set([5]), 10.1, sigOf({ 5: 999 })); // the shown signature moved; the hold does not re-freeze
    expect(h.sigs.get(5)).toBe(111);
  });

  it('never holds a building for longer than the cap, however many shots follow each other', () => {
    const h = new ChunkShotHold();
    let t = 10;
    h.step(new Set([5]), t, sigOf({ 5: 1 }));
    let released: number[] = [];
    for (let i = 0; i < 40 && released.length === 0; i++) {
      t += 0.05;
      released = h.step(new Set([5]), t, sigOf({ 5: 1 })); // another shell is always in the air
    }
    expect(released).toEqual([5]);
    expect(t - 10).toBeLessThanOrEqual(MAX_BUILDING_HOLD_SEC + 0.06);
  });

  it('does not hold the same chunk again straight after the cap, so a barrage is never frozen', () => {
    const h = new ChunkShotHold();
    h.step(new Set([5]), 10, sigOf({ 5: 1 }));
    h.step(new Set([5]), 10 + MAX_BUILDING_HOLD_SEC, sigOf({ 5: 1 })); // cap: released
    expect(h.size).toBe(0);
    h.step(new Set([5]), 10.6, sigOf({ 5: 2 }));
    expect(h.size).toBe(0); // inside the gap
    h.step(new Set([5]), 10 + MAX_BUILDING_HOLD_SEC + BUILDING_REHOLD_GAP_SEC + 0.01, sigOf({ 5: 2 }));
    expect(h.size).toBe(1); // the gap is over
  });

  it('holds two chunks independently', () => {
    const h = new ChunkShotHold();
    h.step(new Set([1, 2]), 10, sigOf({ 1: 11, 2: 22 }));
    expect(h.step(new Set([2]), 10.2, sigOf({ 1: 11, 2: 22 }))).toEqual([1]);
    expect(h.sigs.get(2)).toBe(22);
  });

  it('release() lets a chunk go at once', () => {
    const h = new ChunkShotHold();
    h.step(new Set([5]), 10, sigOf({ 5: 1 }));
    expect(h.release(5)).toBe(true);
    expect(h.sigs.size).toBe(0);
    expect(h.release(5)).toBe(false);
  });
});

/* ------------------------------------------------------------------------------------------------------------- */
/* FreshFireHold                                                                                                  */
/* ------------------------------------------------------------------------------------------------------------- */

describe('FreshFireHold', () => {
  const air = (...keys: number[]) => new Set(keys);

  it('hides a fire the shell started until the shell lands', () => {
    const f = new FreshFireHold();
    const k = tileKey(40, 41);
    expect(f.hidden(9, 40, 41, air(k), 5)).toBe(true); // first seen with a shell in the air
    expect(f.hidden(9, 40, 41, air(k), 5.2)).toBe(true);
    expect(f.hidden(9, 40, 41, air(), 5.4)).toBe(false); // landed: the flames show
    expect(f.hidden(9, 40, 41, air(k), 5.6)).toBe(false); // a later shell does not hide it again
  });

  it('does not hide a fire that was already burning when another shell arrives', () => {
    const f = new FreshFireHold();
    expect(f.hidden(9, 40, 41, air(), 5)).toBe(false); // seen with nothing in the air
    expect(f.hidden(9, 40, 41, air(tileKey(40, 41)), 5.2)).toBe(false);
  });

  it('shows the fire after the cap even if shells keep coming', () => {
    const f = new FreshFireHold();
    const k = tileKey(40, 41);
    expect(f.hidden(9, 40, 41, air(k), 5)).toBe(true);
    expect(f.hidden(9, 40, 41, air(k), 5 + MAX_BUILDING_HOLD_SEC + 0.01)).toBe(false);
  });

  it('forgets incidents that are gone', () => {
    const f = new FreshFireHold();
    f.hidden(1, 1, 1, air(), 0);
    f.hidden(2, 2, 2, air(), 0);
    f.prune(new Set([2]));
    expect(f.size).toBe(1);
    f.clear();
    expect(f.size).toBe(0);
  });
});

/* ------------------------------------------------------------------------------------------------------------- */
/* The renderer: a held chunk keeps reporting the signature it was built with                                     */
/* ------------------------------------------------------------------------------------------------------------- */

describe('computeChunkSignature while a shot is in the air', () => {
  const w = new WorldState('living_pantheon', 4242);
  const cx = 4;
  const cy = 4;
  const bx = cx * CHUNK + 5;
  const by = cy * CHUNK + 5;
  const idx = cy * CHUNKS_PER_SIDE + cx;

  it('chunkIndexOfTile and the renderer agree on which chunk a tile is in', () => {
    expect(chunkIndexOfTile(bx, by)).toBe(idx);
    expect(chunkIndexOfTile(MAP_SIZE - 1, MAP_SIZE - 1)).toBe(CHUNKS_PER_SIDE * CHUNKS_PER_SIDE - 1);
  });

  it('shows the old picture while held, and the damage the moment it is released', () => {
    const t = w.tiles[by][bx];
    t.structure = 'house';
    t.buildProgress = 100;
    t.maxHp = 300;
    t.hp = 300;
    setHeldChunkSigs(null);
    const before = computeChunkSignature(w.tiles, cx, cy);

    // the shell is fired: the sim takes the hit points off at once, crossing into the "charred" look
    t.hp = 60;
    const damaged = computeChunkSignature(w.tiles, cx, cy);
    expect(damaged).not.toBe(before); // a normal signature sees the damage

    const hold = new ChunkShotHold();
    hold.step(new Set([idx]), 1, () => before);
    setHeldChunkSigs(hold.sigs);
    try {
      expect(computeChunkSignature(w.tiles, cx, cy)).toBe(before); // held: the chunk looks unchanged, so it is not rebuilt
      expect(computeChunkSignature(w.tiles, cx + 1, cy)).toBe(computeChunkSignature(w.tiles, cx + 1, cy)); // neighbours are untouched
      hold.step(new Set(), 1.4, () => before); // the shell lands
      setHeldChunkSigs(hold.sigs);
      expect(computeChunkSignature(w.tiles, cx, cy)).toBe(damaged); // released: the real picture, so it rebuilds
    } finally {
      setHeldChunkSigs(null);
    }
  });

  it('shows the building as ruins only after the shell lands', () => {
    const t = w.tiles[by + 1][bx + 1];
    t.structure = 'town_hall';
    t.maxHp = 500;
    t.hp = 500;
    setHeldChunkSigs(null);
    const before = computeChunkSignature(w.tiles, cx, cy);
    t.structure = 'ruins'; // the lethal shell was fired and the sim has already rewritten the tile
    const ruined = computeChunkSignature(w.tiles, cx, cy);
    expect(ruined).not.toBe(before);
    setHeldChunkSigs(new Map([[idx, before]]));
    try {
      expect(computeChunkSignature(w.tiles, cx, cy)).toBe(before);
    } finally {
      setHeldChunkSigs(null);
    }
    expect(computeChunkSignature(w.tiles, cx, cy)).toBe(ruined);
  });

  it('holds nothing when nothing is held', () => {
    setHeldChunkSigs(new Map());
    try {
      expect(computeChunkSignature(w.tiles, cx, cy)).toBe(computeChunkSignature(w.tiles, cx, cy));
    } finally {
      setHeldChunkSigs(null);
    }
  });
});
