/**
 * [feat-resource-deposits-fish-game] Each finished Hunting Lodge of the player keeps a small herd of deer alive around it.
 *
 * The herd is as big as the wild country around the lodge can hold (one deer per 40 habitat tiles within 10 tiles, at
 * most 5), counts the deer already near it, grows one deer every HERD_REGROW_TICKS ticks at the full herd of 5 and
 * proportionally more slowly in poorer country (cap c: one deer every 40 / c ticks on average), and stops at the world's
 * wildlife ceiling and well before the 260-unit ambient cap. It is the player's only: a rival's (hand-placed or captured) lodge, a lodge
 * still being built and a world with no lodge get nothing. The herd never draws from the world's rng.
 *
 * Most tests call `stepHerds` directly on a carved woodland (cheap); the wiring tests run real world ticks.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { invalidateRealtimeStructureCensus } from '../sim/structureCensus.ts';
import {
  HABITAT_PER_DEER,
  HABITAT_RADIUS,
  HERD_MAX,
  HERD_MIN_FROM_LODGE,
  HERD_REGROW_TICKS,
  HERD_UNIT_LIMIT,
  HUNT_RANGE,
  WILDLIFE_CEILING,
  deerNear,
  habitatCount,
  herdCap,
  isHabitat,
  stepHerds,
} from '../sim/hunting.ts';
import { MAP_SIZE, type Civilization, type Tile, type UnitAgent } from '../types.ts';

const SEED = 2026;
// Open country far from every capital on seed 2026 (the fishing tests carve the same ground).
const BOX = { x0: 50, x1: 112, y0: 10, y1: 72 };
const LX = 82;
const LY = 40;
// A second lodge's place: more than 22 tiles from the first, so neither one's deer can be in range of the other, and on
// the same beat ((7x + 13y) mod HERD_REGROW_TICKS is the same for both; the rival test below asserts it), so the two
// always get their turn on the same tick.
const RX = 62;
const RY = 28;

function setWoods(t: Tile): void {
  t.terrain = 'forest';
  t.elevation = 1;
  t.structure = 'none';
  t.zone = 'none';
  t.resourceNode = 'none';
  t.resourceAmount = 0;
  t.ownerCivId = null;
  t.buildProgress = 100;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
  t.roadStyle = undefined;
  t.onFire = 0;
  t.plagueTimer = 0;
}

/** A world with the box carved to open woodland and no units at all, so a test's deer are the only wildlife. */
function woodsWorld(rivals = false): { w: WorldState; me: Civilization } {
  const w = new WorldState('living_pantheon', SEED, false, { rivals });
  for (let y = BOX.y0; y <= BOX.y1; y++) for (let x = BOX.x0; x <= BOX.x1; x++) setWoods(w.tiles[y][x]);
  w.units.length = 0;
  w.totalTicks = 0;
  return { w, me: w.getChosenCiv() };
}

/** A finished (or part-built) lodge. Placing a lodge on forest turns the tile to grass, so the helper does too. */
function lodgeAt(w: WorldState, x: number, y: number, owner: number | null, progress = 100): Tile {
  const t = w.tiles[y][x];
  t.terrain = 'grass';
  t.structure = 'hunting_lodge';
  t.ownerCivId = owner;
  t.buildProgress = progress;
  t.level = 1;
  t.hp = 120;
  t.maxHp = 120;
  invalidateRealtimeStructureCensus(w);
  return t;
}

function addDeer(w: WorldState, x: number, y: number, hp = 30): UnitAgent {
  return w.spawnUnit({
    role: 'wildlife',
    civId: null,
    x: x + 0.5,
    y: y + 0.5,
    tx: x + 0.5,
    ty: y + 0.5,
    state: 'idle',
    homeX: x,
    homeY: y,
    carryType: 'none',
    carryAmount: 0,
    hp,
    maxHp: 30,
    attack: 0,
    cooldown: 0,
    era: 1,
    animPhase: 0,
    stateTimer: 2,
  });
}

/** `n` units of nobody's that are not wildlife (traffic, say): they only fill the unit list. */
function crowd(w: WorldState, n: number): void {
  for (let i = 0; i < n; i++) {
    w.spawnUnit({
      role: 'freight_truck',
      civId: null,
      x: 3.5,
      y: 3.5,
      tx: 3.5,
      ty: 3.5,
      state: 'idle',
      homeX: 3,
      homeY: 3,
      carryType: 'none',
      carryAmount: 0,
      hp: 50,
      maxHp: 50,
      attack: 0,
      cooldown: 0,
      era: 1,
      animPhase: 0,
      stateTimer: 5,
    });
  }
}

/** `n` live deer spread over the far north-west corner, 40+ tiles from the lodge. */
function farDeer(w: WorldState, n: number): void {
  for (let i = 0; i < n; i++) addDeer(w, 4 + (i % 40), 4 + Math.floor(i / 40));
}

const wildlife = (w: WorldState): UnitAgent[] => w.units.filter((u) => u.role === 'wildlife' && u.hp > 0);
const herd = (w: WorldState): UnitAgent[] => deerNear(w, LX, LY, HUNT_RANGE);

/** Step the herd `ticks` ticks (the world tick counter advances by hand: no other system runs). */
function run(w: WorldState, civ: Civilization, lodges: Tile[], ticks: number, each?: (tick: number) => void): void {
  for (let i = 0; i < ticks; i++) {
    w.totalTicks++;
    stepHerds(w, civ, lodges);
    each?.(w.totalTicks);
  }
}

/** Set the tick counter so the lodge's beat falls on the next `stepWorldTick` (it adds 1 before anything runs). */
function beatOnNextTick(w: WorldState, lodge: Tile): void {
  const phase = (lodge.x * 7 + lodge.y * 13) % HERD_REGROW_TICKS;
  w.totalTicks = HERD_REGROW_TICKS * 10 - phase - 1;
}

/** Whether a lattice offset is within `r` tiles of the centre (what the brute-force expectations below count). */
function inRadius(dx: number, dy: number, r: number): boolean {
  return dx * dx + dy * dy <= r * r;
}

/** A lodge with its whole radius built over, then `habitat` bare tiles left at least 5 from the lodge. */
function blockWith(habitat: number): { w: WorldState; me: Civilization; lodge: Tile } {
  const { w, me } = woodsWorld();
  const lodge = lodgeAt(w, LX, LY, me.id);
  let left = habitat;
  for (let dy = -HABITAT_RADIUS; dy <= HABITAT_RADIUS; dy++) {
    for (let dx = -HABITAT_RADIUS; dx <= HABITAT_RADIUS; dx++) {
      if (!inRadius(dx, dy, HABITAT_RADIUS) || (dx === 0 && dy === 0)) continue;
      const t = w.tiles[LY + dy][LX + dx];
      if (left > 0 && Math.hypot(dx, dy) >= HERD_MIN_FROM_LODGE) {
        left--;
      } else {
        t.structure = 'house';
        t.terrain = 'grass';
        t.ownerCivId = me.id;
      }
    }
  }
  expect(left).toBe(0);
  return { w, me, lodge };
}

describe('the herd numbers', () => {
  it('uses the numbers of the design, and stays well under the 260 ambient unit cap', () => {
    expect([HABITAT_RADIUS, HABITAT_PER_DEER, HERD_MAX, HERD_REGROW_TICKS, HERD_MIN_FROM_LODGE, WILDLIFE_CEILING, HUNT_RANGE]).toEqual([
      10, 40, 5, 8, 5, 120, 12, // HERD_REGROW_TICKS 30 -> 8: the hunter's pay rate [feat-resource-deposits-fish-game task 6]
    ]);
    expect(HERD_UNIT_LIMIT).toBeLessThanOrEqual(240);
    expect(HERD_UNIT_LIMIT).toBeGreaterThan(150);
  });

  it('herdCap is 0 below 40 habitat tiles, 1 at 40, 5 from 200 up', () => {
    expect([0, 1, 39].map(herdCap)).toEqual([0, 0, 0]);
    expect([40, 79].map(herdCap)).toEqual([1, 1]);
    expect([80, 119].map(herdCap)).toEqual([2, 2]);
    expect([120, 159].map(herdCap)).toEqual([3, 3]);
    expect([160, 199].map(herdCap)).toEqual([4, 4]);
    expect([200, 201, 316, 1000].map(herdCap)).toEqual([5, 5, 5, 5]);
    // never negative, never fractional, never NaN
    expect(herdCap(-5)).toBe(0);
    expect(herdCap(Number.NaN)).toBe(0);
  });
});

describe('what counts as habitat', () => {
  let base: Tile | null = null;
  /** A copy of a bare woodland tile with `patch` applied. */
  const mk = (patch: Partial<Tile>): Tile => {
    base ??= woodsWorld().w.tiles[LY][LX + 6];
    return { ...base, ...patch };
  };

  it('grass, forest and fertile land at ground level with nothing built on it', () => {
    expect(isHabitat(mk({ terrain: 'grass' }))).toBe(true);
    expect(isHabitat(mk({ terrain: 'forest' }))).toBe(true);
    expect(isHabitat(mk({ terrain: 'fertile' }))).toBe(true);
  });

  it('isHabitat is false on roads, buildings, water and hills', () => {
    expect(isHabitat(mk({ structure: 'road', roadStyle: 'cobble' }))).toBe(false);
    for (const structure of ['house', 'farm', 'hunting_lodge', 'lumber_camp', 'park'] as const) {
      expect(isHabitat(mk({ structure })), structure).toBe(false);
    }
    expect(isHabitat(mk({ terrain: 'water', elevation: 0 }))).toBe(false);
    expect(isHabitat(mk({ terrain: 'deep_water', elevation: 0 }))).toBe(false);
    expect(isHabitat(mk({ terrain: 'hill', elevation: 2 }))).toBe(false);
    expect(isHabitat(mk({ terrain: 'hill', elevation: 1 }))).toBe(false);
    for (const terrain of ['mountain', 'sand', 'lava', 'scorched'] as const) {
      expect(isHabitat(mk({ terrain })), terrain).toBe(false);
    }
    // meadow raised or sunk off ground level is not wild country either
    for (const elevation of [0, 2, 3, 4] as const) expect(isHabitat(mk({ terrain: 'grass', elevation })), `grass at ${elevation}`).toBe(false);
  });

  it('habitatCount counts bare habitat within 10 tiles, never the lodge tile itself', () => {
    const { w: world } = woodsWorld();
    // all woods: the 317 tiles within 10 of a point, less the one the lodge stands on
    expect(habitatCount(world, LX, LY)).toBe(317);
    lodgeAt(world, LX, LY, world.getChosenCiv().id);
    expect(habitatCount(world, LX, LY)).toBe(316); // a lodge placed on forest left grass under it: not counted
    world.tiles[LY][LX + 3].structure = 'house';
    world.tiles[LY + 4][LX].structure = 'road';
    world.tiles[LY - 5][LX + 2].terrain = 'water';
    world.tiles[LY - 5][LX + 2].elevation = 0;
    expect(habitatCount(world, LX, LY)).toBe(313);
    // a built tile beyond the radius (dx 10, dy 3: 109 > 100) changes nothing, one at the edge (dx 10, dy 0) does
    world.tiles[LY + 3][LX + 10].structure = 'house';
    expect(habitatCount(world, LX, LY)).toBe(313);
    world.tiles[LY][LX + 10].structure = 'house';
    expect(habitatCount(world, LX, LY)).toBe(312);
  });

  it('habitatCount at the edge of the map counts the tiles that exist and reads nothing out of bounds', () => {
    const { w: world } = woodsWorld();
    for (const [cx, cy] of [[0, 0], [1, 1], [MAP_SIZE - 1, MAP_SIZE - 1], [MAP_SIZE - 2, 3]] as const) {
      let expected = 0;
      for (let y = Math.max(0, cy - 10); y <= Math.min(MAP_SIZE - 1, cy + 10); y++) {
        for (let x = Math.max(0, cx - 10); x <= Math.min(MAP_SIZE - 1, cx + 10); x++) {
          if (inRadius(x - cx, y - cy, 10) && isHabitat(world.tiles[y][x])) expected++;
        }
      }
      expect(habitatCount(world, cx, cy), `${cx},${cy}`).toBe(expected);
    }
  });
});

describe('deerNear', () => {
  it('lists the live wildlife within range of the tile, nothing else', () => {
    const { w, me } = woodsWorld();
    const inside = addDeer(w, LX + 11, LY);
    addDeer(w, LX + 13, LY); // 13 tiles out
    addDeer(w, LX, LY - 6, 0); // dead
    const villager = addDeer(w, LX + 1, LY);
    villager.role = 'villager';
    villager.civId = me.id;
    expect(deerNear(w, LX, LY, HUNT_RANGE).map((u) => u.id)).toEqual([inside.id]);
    expect(deerNear(w, LX, LY, 14).length).toBe(2);
    expect(deerNear(w, LX, LY, 2).length).toBe(0);
    expect(deerNear(w, 4, 4, HUNT_RANGE).length).toBe(0);
  });
});

describe('a lodge keeps a herd', () => {
  it('a lodge in woods grows its herd to the cap of 5 and never beyond', () => {
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id);
    expect(herdCap(habitatCount(w, LX, LY))).toBe(HERD_MAX);
    let peak = 0;
    let fullAt = -1;
    run(w, me, [lodge], 600, (tick) => {
      const n = herd(w).length;
      peak = Math.max(peak, n);
      if (n === HERD_MAX && fullAt < 0) fullAt = tick;
      expect(wildlife(w).length).toBe(n); // every deer there is, is the lodge's
    });
    expect(peak).toBe(HERD_MAX);
    expect(herd(w).length).toBe(HERD_MAX);
    expect(wildlife(w).length).toBe(HERD_MAX);
    // a lodge with room for the full 5 fires on every beat, one deer each HERD_REGROW_TICKS ticks: the fifth deer is the
    // fifth firing, between 4 and 5 beats in
    expect(fullAt).toBeGreaterThan(4 * HERD_REGROW_TICKS);
    expect(fullAt).toBeLessThanOrEqual(5 * HERD_REGROW_TICKS);
  });

  it('adds a deer only on the lodge\'s own beat, (tick + 7x + 13y) mod HERD_REGROW_TICKS', () => {
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id);
    const beats: number[] = [];
    let seen = 0;
    run(w, me, [lodge], 200, (tick) => {
      const n = wildlife(w).length;
      if (n > seen) beats.push(tick);
      seen = n;
    });
    expect(beats.length).toBe(5);
    for (const tick of beats) expect((tick + LX * 7 + LY * 13) % HERD_REGROW_TICKS).toBe(0);
  });

  it('the poorer the country, the slower the herd grows: a lodge with room for c deer adds c deer in every 5 of its beats, one every 40 / c ticks on average', () => {
    // Each deer is taken as soon as it appears (a hunter keeping up), so the herd never fills and the beat alone decides.
    const spawnsOver = (ticks: number, w: WorldState, me: Civilization, lodge: Tile): number[] => {
      const at: number[] = [];
      run(w, me, [lodge], ticks, (tick) => {
        if (wildlife(w).length > 0) at.push(tick);
        w.units = w.units.filter((u) => u.role !== 'wildlife');
      });
      return at;
    };
    const stagger = LX * 7 + LY * 13;
    // habitat tiles left bare -> the herd that country holds
    for (const [habitat, cap] of [[50, 1], [100, 2], [130, 3], [170, 4], [240, 5]] as const) {
      const { w, me, lodge } = blockWith(habitat);
      expect(herdCap(habitatCount(w, LX, LY)), `habitat ${habitat}`).toBe(cap);
      const at = spawnsOver(400, w, me, lodge); // 400 ticks = 50 beats = exactly 10 runs of 5 beats
      expect(at.length, `cap ${cap}`).toBe(10 * cap);
      for (const tick of at) expect((tick + stagger) % HERD_REGROW_TICKS, `cap ${cap}`).toBe(0); // only on its own beat
      // the pattern repeats every 5 beats: any `cap` deer later is exactly 5 beats later
      for (let i = cap; i < at.length; i++) expect(at[i] - at[i - cap], `cap ${cap}`).toBe(HERD_MAX * HERD_REGROW_TICKS);
    }
    // no room at all: never a deer
    const bare = blockWith(0);
    expect(spawnsOver(400, bare.w, bare.me, bare.lodge).length).toBe(0);
  });

  it('a lodge in a built-up block holds at most 1 deer', () => {
    for (const [habitat, expectedHerd] of [[0, 0], [39, 0], [40, 1], [60, 1], [79, 1], [80, 2]] as const) {
      const { w, me, lodge } = blockWith(habitat);
      expect(habitatCount(w, LX, LY), `habitat ${habitat}`).toBe(habitat);
      let peak = 0;
      run(w, me, [lodge], 600, () => {
        peak = Math.max(peak, wildlife(w).length);
      });
      expect(peak, `habitat ${habitat}`).toBe(expectedHerd);
      expect(wildlife(w).length, `habitat ${habitat}`).toBe(expectedHerd);
    }
  });

  it('existing deer in range count toward the cap: a lodge with 5 ambient deer around spawns none', () => {
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id);
    for (let i = 0; i < 5; i++) addDeer(w, LX - 7 + i * 3, LY + 8);
    expect(herd(w).length).toBe(5);
    run(w, me, [lodge], 600);
    expect(wildlife(w).length).toBe(5);
  });

  it('with 3 ambient deer around it a lodge adds only the 2 that bring the herd to 5', () => {
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id);
    for (let i = 0; i < 3; i++) addDeer(w, LX + 8, LY - 4 + i * 4);
    run(w, me, [lodge], 600);
    expect(herd(w).length).toBe(5);
    expect(wildlife(w).length).toBe(5);
  });

  it('deer out of range, and dead ones, do not count toward the herd', () => {
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id);
    for (let i = 0; i < 5; i++) addDeer(w, LX + 20, LY - 8 + i * 4); // 20 tiles out: another country
    for (let i = 0; i < 5; i++) addDeer(w, LX - 8, LY - 8 + i * 4, 0); // right here, but dead
    run(w, me, [lodge], 600);
    expect(herd(w).length).toBe(HERD_MAX);
    expect(wildlife(w).length).toBe(HERD_MAX + 5);
  });

  it('a lodge never spawns a deer on a non-habitat tile or closer than 5 tiles to itself', () => {
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id);
    // Speckle the radius with houses, ponds, roads and hills: about half of it is not wild country.
    for (let dy = -HABITAT_RADIUS - 2; dy <= HABITAT_RADIUS + 2; dy++) {
      for (let dx = -HABITAT_RADIUS - 2; dx <= HABITAT_RADIUS + 2; dx++) {
        if (dx === 0 && dy === 0) continue;
        const t = w.tiles[LY + dy][LX + dx];
        const k = (dx + 2 * dy + 8000) % 8;
        if (k === 0) t.structure = 'house';
        else if (k === 1) {
          t.terrain = 'water';
          t.elevation = 0;
        } else if (k === 2) {
          t.structure = 'road';
          t.roadStyle = 'cobble';
        } else if (k === 3) {
          t.terrain = 'hill';
          t.elevation = 2;
        }
      }
    }
    const cap = herdCap(habitatCount(w, LX, LY));
    expect(cap).toBeGreaterThanOrEqual(2);
    expect(cap).toBeLessThan(HERD_MAX);
    let samples = 0;
    const distinct = new Set<string>();
    for (let round = 0; round < 30; round++) {
      run(w, me, [lodge], 200);
      const deer = wildlife(w);
      expect(deer.length).toBe(cap);
      for (const u of deer) {
        const t = w.tiles[Math.floor(u.y)][Math.floor(u.x)];
        expect(isHabitat(t), `deer on ${t.terrain}/${t.structure}/${t.elevation}`).toBe(true);
        const d = Math.hypot(t.x - LX, t.y - LY);
        expect(d).toBeGreaterThanOrEqual(HERD_MIN_FROM_LODGE);
        expect(d).toBeLessThanOrEqual(HABITAT_RADIUS);
        distinct.add(`${t.x},${t.y}`);
        samples++;
      }
      w.units.length = 0; // the herd is gone: it grows back from nothing
    }
    expect(samples).toBe(30 * cap);
    expect(distinct.size).toBeGreaterThan(cap * 4); // spread over the country, not the same spot every time
  });

  it('a new deer is a plain ambient deer: the same stats as the map\'s own, idle on its tile', () => {
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id);
    run(w, me, [lodge], 40);
    const [d] = wildlife(w);
    expect(d).toBeDefined();
    expect(d.civId).toBeNull();
    expect([d.hp, d.maxHp, d.attack, d.era, d.carryAmount]).toEqual([30, 30, 0, 1, 0]);
    expect(d.state).toBe('idle');
    expect([d.x, d.y]).toEqual([Math.floor(d.x) + 0.5, Math.floor(d.y) + 0.5]);
    expect([d.tx, d.ty]).toEqual([d.x, d.y]);
    expect([d.homeX, d.homeY]).toEqual([Math.floor(d.x), Math.floor(d.y)]);
    expect(d.animPhase).toBeGreaterThanOrEqual(0);
    expect(d.animPhase).toBeLessThan(Math.PI * 2);
    expect(d.stateTimer).toBeGreaterThanOrEqual(1);
    expect(d.stateTimer).toBeLessThanOrEqual(4);
  });
});

describe('the ceilings', () => {
  it('no deer spawn once total wildlife reaches the ceiling', () => {
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id);
    farDeer(w, WILDLIFE_CEILING);
    expect(wildlife(w).length).toBe(WILDLIFE_CEILING);
    run(w, me, [lodge], 600);
    expect(wildlife(w).length).toBe(WILDLIFE_CEILING);
    expect(herd(w).length).toBe(0);
  });

  it('a world 2 under the ceiling takes 2 more deer and then stops; dead deer do not count', () => {
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id);
    farDeer(w, WILDLIFE_CEILING - 2);
    for (let i = 0; i < 8; i++) addDeer(w, 30 + i, 10, 0); // dead: no part of the count
    run(w, me, [lodge], 600);
    expect(wildlife(w).length).toBe(WILDLIFE_CEILING);
    expect(herd(w).length).toBe(2);
  });

  it('none spawn with the unit list near the 260 cap, and the civ spawner still spawns in that world', () => {
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id);
    crowd(w, 255);
    expect(w.units.length).toBe(255);
    run(w, me, [lodge], 600);
    expect(wildlife(w).length).toBe(0);
    expect(w.units.length).toBe(255);
  });

  it('through real world ticks in a crowded world: no lodge deer, the civ gets its people, and the deer come once there is room', () => {
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id);
    crowd(w, 255);
    const people = (): number => w.units.filter((u) => u.civId === me.id && u.role !== 'avatar').length;
    const tick = (n: number): void => {
      for (let i = 0; i < n; i++) {
        me.food = Math.max(me.food, 400);
        beatOnNextTick(w, lodge); // every one of these ticks is the lodge's beat
        w.stepWorldTick();
      }
    };
    expect(people()).toBe(0);
    tick(4);
    expect(wildlife(w).length).toBe(0); // four beats, none taken: the world is full
    expect(people()).toBeGreaterThan(0); // and the spawner was never starved by it
    // Make room: the same beats now grow the herd.
    w.units = w.units.filter((u) => u.role !== 'freight_truck');
    crowd(w, 100);
    tick(3);
    expect(herd(w).length).toBe(3);
  }, 60000);

  it('lodge deer never take the unit list past HERD_UNIT_LIMIT', () => {
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id);
    crowd(w, HERD_UNIT_LIMIT - 2);
    run(w, me, [lodge], 600);
    expect(wildlife(w).length).toBe(2);
    expect(w.units.length).toBe(HERD_UNIT_LIMIT);
  });
});

describe('only the player\'s finished lodge keeps a herd', () => {
  it('no lodge, no spawns', () => {
    const { w, me } = woodsWorld();
    run(w, me, [], 300);
    expect(w.units.length).toBe(0);
  });

  it('a half-built lodge spawns none, and the herd starts when it is finished', () => {
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id, 99);
    run(w, me, [lodge], 300);
    expect(w.units.length).toBe(0);
    lodge.buildProgress = 100;
    run(w, me, [lodge], 40);
    expect(wildlife(w).length).toBeGreaterThan(0);
  });

  it('a tile that is no longer a lodge, or a lodge that changed hands, spawns none', () => {
    const { w, me } = woodsWorld(true);
    const rival = w.civs.find((c) => c.id !== me.id)!;
    const gone = lodgeAt(w, LX, LY, me.id);
    gone.structure = 'none'; // bulldozed since the list was made
    const captured = lodgeAt(w, LX + 15, LY, rival.id); // now the rival's: it is in the player's list by mistake
    run(w, me, [gone, captured], 300);
    expect(w.units.length).toBe(0);
  });

  it('a rival\'s lodge (placed by hand) spawns none, for the rival and for the player\'s own pass', () => {
    const { w, me } = woodsWorld(true);
    const rival = w.civs.find((c) => c.id !== me.id)!;
    const lodge = lodgeAt(w, LX, LY, rival.id);
    run(w, rival, [lodge], 300);
    expect(w.units.length).toBe(0);
    run(w, me, [lodge], 300);
    expect(w.units.length).toBe(0);
  });

  it('through real world ticks: the player\'s lodge grows a herd, and a rival\'s lodge on the same beat never does', () => {
    const { w, me } = woodsWorld(true);
    const rival = w.civs.find((c) => c.id !== me.id)!;
    const mine = lodgeAt(w, LX, LY, me.id);
    const theirs = lodgeAt(w, RX, RY, rival.id);
    const rivalHerd = (): number => deerNear(w, RX, RY, HUNT_RANGE).length;
    // the two lodges really do share a beat, so the rival's zero below is the rule at work and not a missed turn
    expect((RX * 7 + RY * 13) % HERD_REGROW_TICKS).toBe((LX * 7 + LY * 13) % HERD_REGROW_TICKS);
    for (let i = 0; i < 3; i++) {
      beatOnNextTick(w, mine); // the two lodges share a beat: both get their turn on all three ticks
      w.stepWorldTick();
    }
    expect(mine.structure).toBe('hunting_lodge');
    expect(mine.ownerCivId).toBe(me.id);
    expect(herd(w).length).toBe(3);
    expect(theirs.structure).toBe('hunting_lodge'); // still standing and finished, so zero deer means something
    expect(theirs.buildProgress).toBe(100);
    expect(theirs.ownerCivId).toBe(rival.id);
    expect(rivalHerd()).toBe(0);
  }, 60000);

  it('through real world ticks: a lodge still being built grows nothing, a finished one does', () => {
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id, 0);
    beatOnNextTick(w, lodge);
    w.stepWorldTick();
    expect(lodge.buildProgress).toBeLessThan(100);
    expect(herd(w).length).toBe(0);
    lodge.buildProgress = 100;
    beatOnNextTick(w, lodge);
    w.stepWorldTick();
    expect(herd(w).length).toBe(1);
  }, 60000);
});

describe('the herd and the world\'s random numbers', () => {
  it('herd growth uses no rng: the herd step never calls the world\'s generator', () => {
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id);
    let calls = 0;
    const real = w.rng.bind(w);
    w.rng = (): number => {
      calls++;
      return real();
    };
    run(w, me, [lodge], 300);
    expect(wildlife(w).length).toBe(HERD_MAX); // it did spawn
    expect(calls).toBe(0);
  });

  it('the world\'s rng sequence after 100 ticks equals a twin world: one grows its herd, the other already has it', () => {
    // Not a twin with no lodge at all: any owned building takes a draw when the civ changes era (checkAndAdvanceEra rolls
    // once per structure), so the lodge's own presence moves the sequence. Both worlds here have the lodge; only the herd
    // differs, so what the test pins is the herd's growth.
    const build = (fullHerd: boolean): WorldState => {
      const { w, me } = woodsWorld();
      lodgeAt(w, LX, LY, me.id);
      if (fullHerd) for (let i = 0; i < HERD_MAX; i++) addDeer(w, LX + 7, LY - 4 + i * 2);
      return w;
    };
    const growing = build(false);
    const full = build(true);
    for (let i = 0; i < 100; i++) {
      growing.stepWorldTick();
      full.stepWorldTick();
    }
    expect(herd(growing).length).toBeGreaterThanOrEqual(3); // it grew: the lodge fires every HERD_REGROW_TICKS ticks
    expect(herd(growing).length).toBeLessThanOrEqual(HERD_MAX);
    expect(herd(full).length).toBe(HERD_MAX);
    expect(growing.rng()).toBe(full.rng());
    expect(growing.rng()).toBe(full.rng());
  }, 90000);
});

describe('the herd step is cheap', () => {
  it('the herd step reads only the lodge list, not the whole map', () => {
    const { w, me } = woodsWorld();
    const lodges = [lodgeAt(w, LX, LY, me.id), lodgeAt(w, RX, RY, me.id)];
    let reads = 0;
    const countRow = (row: Tile[]): Tile[] =>
      new Proxy(row, {
        get(target, prop, receiver) {
          if (typeof prop === 'string' && /^\d+$/.test(prop)) reads++;
          return Reflect.get(target, prop, receiver);
        },
      });
    const tiles = new Proxy(w.tiles, {
      get(target, prop, receiver) {
        if (typeof prop === 'string' && /^\d+$/.test(prop)) return countRow(target[Number(prop)]);
        return Reflect.get(target, prop, receiver);
      },
    });
    const ctx = new Proxy(w, {
      get(target, prop) {
        if (prop === 'tiles') return tiles;
        const v = Reflect.get(target, prop, target);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
    const side = 2 * HABITAT_RADIUS + 1;
    // 3 x HERD_REGROW_TICKS ticks = 3 beats of each lodge (a lodge's beat comes round once every HERD_REGROW_TICKS ticks)
    for (let i = 0; i < 3 * HERD_REGROW_TICKS; i++) {
      ctx.totalTicks++;
      stepHerds(ctx, me, lodges);
    }
    expect(wildlife(w).length).toBe(6); // both lodges grew deer through the proxy, so the reads below are real
    expect(reads).toBeGreaterThan(0);
    // a lodge reads at most its own 21x21 box once per beat, and 6 beats ran: never anywhere near the 65,536 tiles
    expect(reads).toBeLessThanOrEqual(6 * side * side);
    expect(reads).toBeLessThan((MAP_SIZE * MAP_SIZE) / 20);
  });

  it('a lodge with its full herd reads no tiles at all', () => {
    const { w, me } = woodsWorld();
    const lodge = lodgeAt(w, LX, LY, me.id);
    for (let i = 0; i < HERD_MAX; i++) addDeer(w, LX + 7, LY - 4 + i * 2);
    let reads = 0;
    const tiles = new Proxy(w.tiles, {
      get(target, prop, receiver) {
        if (typeof prop === 'string' && /^\d+$/.test(prop)) reads++;
        return Reflect.get(target, prop, receiver);
      },
    });
    const ctx = new Proxy(w, {
      get(target, prop) {
        if (prop === 'tiles') return tiles;
        const v = Reflect.get(target, prop, target);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
    for (let i = 0; i < 90; i++) {
      ctx.totalTicks++;
      stepHerds(ctx, me, [lodge]);
    }
    expect(reads).toBe(0);
  });
});
