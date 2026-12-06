/**
 * Three sim optimisations that must not change behaviour (docs/perf/sim_tick_and_frame_audit.md, items 5, 7, 8):
 *  - the elements index: `stepElementsTick` visits only the tiles that need a step instead of all MAP_SIZE² tiles;
 *  - the trusted census age: the realtime structure census is not re-walked every 0.25 s while the game opts in;
 *  - the paladin aura and relation lookups in `stepUnitsRealtime` reuse their arrays instead of allocating per frame.
 * The showcase-city hash comparison (same state with and without the index) is in simIndexesHash.test.ts.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  ELEMENTS_RESYNC_TICKS,
  elementsIndexStats,
  findUnregisteredElementsTiles,
  noteElementsTile,
  setElementsIndexEnabled,
  stepElementsTick,
} from '../sim/elements.ts';
import { WorldState } from '../sim/engine.ts';
import {
  CENSUS_MAX_AGE_S,
  TRUSTED_CENSUS_MAX_AGE_S,
  getRealtimeStructureCensus,
  setRealtimeCensusMaxAge,
  structureCensusStats,
} from '../sim/structureCensus.ts';
import { stepUnitsRealtime } from '../sim/units.ts';
import { MAP_SIZE, type Tile, type UnitAgent } from '../types.ts';

const DT = 1 / 60;

afterEach(() => {
  setElementsIndexEnabled(false);
  setRealtimeCensusMaxAge(CENSUS_MAX_AGE_S);
});

/** Bare grass land, no structures, nothing running; all the natural-tile fields the elements tick reads are neutral. */
function bareWorld(): WorldState {
  const world = new WorldState('living_pantheon', 2026);
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.fertility = 50;
      t.moisture = 50;
      t.structure = 'none';
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.blessedTimer = 0;
      t.onFire = 0;
      t.floodTimer = 0;
      t.lavaAge = 0;
      t.ownerCivId = null;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
  world.units = [];
  world.weather = [];
  return world;
}

/** Everything the elements tick can change, plus the next random draw (so a different draw count shows up). */
function elementsDigest(world: WorldState): string {
  const parts: string[] = [];
  for (const row of world.tiles) {
    for (const t of row) {
      if (t.blessedTimer || t.onFire || t.floodTimer || t.terrain !== 'grass' || t.resourceNode !== 'none' || t.structure !== 'none' || t.fertility !== 50) {
        parts.push(
          `${t.x},${t.y}:${t.terrain}/${t.elevation}/${t.fertility}/${t.moisture}/${t.structure}/${t.hp}/${t.resourceNode}/${t.resourceAmount}/${t.blessedTimer}/${t.onFire}/${t.floodTimer ?? 0}/${t.lavaAge}`
        );
      }
    }
  }
  parts.push(`rng:${world.rng()}`);
  return parts.join('|');
}

type Edit = (t: Tile) => void;

/** A deterministic mix of writes covering every guard in the elements tick. */
const EDITS: Edit[] = [
  (t) => (t.onFire = 6),
  (t) => (t.blessedTimer = 5),
  (t) => (t.floodTimer = 4),
  (t) => {
    t.terrain = 'scorched';
    t.moisture = 70;
  },
  (t) => (t.fertility = 90),
  (t) => {
    t.resourceNode = 'timber';
    t.resourceAmount = 40;
  },
  (t) => {
    t.resourceNode = 'berries';
    t.resourceAmount = 85;
  },
  (t) => {
    t.terrain = 'lava';
    t.lavaAge = 6;
  },
  (t) => {
    t.structure = 'house';
    t.hp = 100;
    t.maxHp = 100;
    t.onFire = 5;
  },
  (t) => {
    t.terrain = 'forest';
    t.onFire = 3;
  },
];

describe('elements index', () => {
  it('visits the same tiles in the same order as the full walk (same state, same random draws)', () => {
    const full = bareWorld();
    const indexed = bareWorld();
    let seed = 12345;
    const rand = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let round = 0; round < 3 * ELEMENTS_RESYNC_TICKS; round++) {
      // Same edits to both worlds. The indexed one is told about each (as the real writers are).
      const edits = round < 2 ? 160 : 60;
      for (let i = 0; i < edits; i++) {
        const x = 2 + Math.floor(rand() * (MAP_SIZE - 4));
        const y = 2 + Math.floor(rand() * (MAP_SIZE - 4));
        const edit = EDITS[Math.floor(rand() * EDITS.length)];
        edit(full.tiles[y][x]);
        edit(indexed.tiles[y][x]);
        if (round > 0) noteElementsTile(indexed, x, y);
      }
      full.totalTicks++;
      indexed.totalTicks++;
      setElementsIndexEnabled(false);
      stepElementsTick(full);
      setElementsIndexEnabled(true);
      stepElementsTick(indexed);
      if (round > 0) expect(findUnregisteredElementsTiles(indexed)).toEqual([]);
      expect(elementsDigest(indexed)).toBe(elementsDigest(full));
    }
    expect(elementsIndexStats.listTicks).toBeGreaterThan(0);
    expect(elementsIndexStats.fullTicks).toBeGreaterThan(1);
  });

  it('a tile written without any registration is still picked up by the periodic full walk', () => {
    const world = bareWorld();
    setElementsIndexEnabled(true);
    world.totalTicks = 100;
    stepElementsTick(world); // builds the index
    const quiet = world.tiles[60][60];
    quiet.onFire = 9; // direct write, nobody notified
    let ticksUntilBurning = 0;
    while (quiet.onFire === 9 && ticksUntilBurning <= ELEMENTS_RESYNC_TICKS + 1) {
      world.totalTicks++;
      stepElementsTick(world);
      ticksUntilBurning++;
    }
    expect(quiet.onFire).toBeLessThan(9);
    expect(ticksUntilBurning).toBeLessThanOrEqual(ELEMENTS_RESYNC_TICKS + 1);
  });

  it('markTileDirty registers a tile at once, and the hook leaves no trace on the world object', () => {
    const world = bareWorld();
    setElementsIndexEnabled(true);
    world.totalTicks = 100;
    stepElementsTick(world);
    const t = world.tiles[70][71];
    t.blessedTimer = 5;
    world.markTileDirty(71, 70);
    world.totalTicks++;
    stepElementsTick(world);
    expect(t.blessedTimer).toBe(4);
    expect(Object.keys(world)).not.toContain('markTileDirty');
    expect(JSON.stringify(Object.keys(world))).not.toContain('markAllRenderDirty');
  });

  it('a new tiles array, a load (tick counter goes back) and a bulk edit each force a full walk', () => {
    const world = bareWorld();
    setElementsIndexEnabled(true);
    world.totalTicks = 100;
    stepElementsTick(world);
    world.totalTicks++;
    stepElementsTick(world);
    const full = (): number => elementsIndexStats.fullTicks;

    let before = full();
    world.totalTicks--;
    stepElementsTick(world);
    expect(full()).toBe(before + 1);

    before = full();
    world.markAllRenderDirty();
    world.totalTicks++;
    stepElementsTick(world);
    expect(full()).toBe(before + 1);

    before = full();
    world.tiles = world.tiles.map((row) => row.slice());
    world.totalTicks++;
    stepElementsTick(world);
    expect(full()).toBe(before + 1);
  });

  it('is off by default: direct writes followed by one stepElementsTick behave as the full walk always did', () => {
    const world = bareWorld();
    world.tiles[40][40].blessedTimer = 3;
    world.tiles[41][40].floodTimer = 3;
    stepElementsTick(world);
    expect(world.tiles[40][40].blessedTimer).toBe(2);
    expect(world.tiles[41][40].floodTimer ?? 0).toBeLessThanOrEqual(2);
  });
});

describe('trusted census age', () => {
  const lake = (): WorldState => {
    const world = new WorldState('living_pantheon', 2026);
    world.units = [];
    return world;
  };

  it('defaults to the 0.25 s bound; opting in cuts the realtime walks and never goes below the default', () => {
    const run = (): number => {
      const world = lake();
      const before = structureCensusStats.walks;
      for (let i = 0; i < 600; i++) getRealtimeStructureCensus(world, DT);
      return structureCensusStats.walks - before;
    };
    const normal = run();
    expect(normal).toBeGreaterThanOrEqual(30);
    setRealtimeCensusMaxAge(TRUSTED_CENSUS_MAX_AGE_S);
    const trusted = run();
    expect(trusted).toBeLessThanOrEqual(Math.ceil(600 * DT / TRUSTED_CENSUS_MAX_AGE_S) + 2);
    setRealtimeCensusMaxAge(0.01);
    expect(run()).toBe(normal);
  });

  it('a placement signal (markTileDirty) or a macro tick still re-walks at once', () => {
    setRealtimeCensusMaxAge(TRUSTED_CENSUS_MAX_AGE_S);
    const world = lake();
    expect(getRealtimeStructureCensus(world, DT).fresh).toBe(true);
    expect(getRealtimeStructureCensus(world, DT).fresh).toBe(false);
    world.markTileDirty(5, 5);
    expect(getRealtimeStructureCensus(world, DT).fresh).toBe(true);
    world.totalTicks++;
    expect(getRealtimeStructureCensus(world, DT).fresh).toBe(true);
    expect(getRealtimeStructureCensus(world, DT).fresh).toBe(false);
  });
});

describe('paladin valor aura (reused index)', () => {
  const spawn = (world: WorldState, role: UnitAgent['role'], civId: number, x: number, y: number, hp: number): UnitAgent =>
    world.spawnUnit({
      role,
      civId,
      x,
      y,
      tx: x,
      ty: y,
      state: 'idle',
      homeX: Math.floor(x),
      homeY: Math.floor(y),
      carryType: 'none',
      carryAmount: 0,
      hp,
      maxHp: 100,
      attack: 10,
      cooldown: 99,
      era: 2,
      animPhase: 0,
      stateTimer: 999,
    });

  const healAfter = (setup: (world: WorldState, soldier: UnitAgent) => void): number => {
    const world = bareWorld();
    const soldier = spawn(world, 'soldier', world.civs[0].id, 100.5, 100.5, 50);
    setup(world, soldier);
    for (const c of world.civs) {
      c.relations = {};
    }
    stepUnitsRealtime(world, 0.1);
    return soldier.hp - 50;
  };

  it('heals a wounded ally only while a living paladin of its own civ stands within 3.8 tiles', () => {
    const none = healAfter(() => undefined);
    const near = healAfter((w) => spawn(w, 'paladin', w.civs[0].id, 102.5, 100.5, 100));
    const far = healAfter((w) => spawn(w, 'paladin', w.civs[0].id, 106.5, 100.5, 100));
    const otherCiv = healAfter((w) => spawn(w, 'paladin', w.civs[1].id, 101.5, 100.5, 100));
    const dead = healAfter((w) => spawn(w, 'paladin', w.civs[0].id, 101.5, 100.5, 0));
    expect(near - none).toBeCloseTo(4.0 * 0.1, 6);
    expect(far).toBeCloseTo(none, 6);
    expect(otherCiv).toBeCloseTo(none, 6);
    expect(dead).toBeCloseTo(none, 6);
  });

  it('keeps no paladin from an earlier frame or world: the aura ends when the paladin goes', () => {
    const world = bareWorld();
    const soldier = spawn(world, 'soldier', world.civs[0].id, 100.5, 100.5, 50);
    const paladin = spawn(world, 'paladin', world.civs[0].id, 101.5, 100.5, 100);
    for (const c of world.civs) c.relations = {};
    stepUnitsRealtime(world, 0.1);
    const withPaladin = soldier.hp - 50;
    paladin.hp = 0;
    soldier.hp = 50;
    stepUnitsRealtime(world, 0.1);
    expect(withPaladin - (soldier.hp - 50)).toBeCloseTo(0.4, 6);
  });
});
