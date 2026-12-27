/**
 * [feat-resource-deposits-fish-game] Fish shoals in the save format, and the places that must take a shoal away when
 * its water stops being shallow water: raising, filling, levelling or converting it clears the node, so a `fish` node
 * never sits on land or under a changed tile.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { PACKED_RESOURCE_BYTE, PACKED_RESOURCE_SHIFT, PACKED_TILE_BYTES, WorldState } from '../sim/engine.ts';
import { FISH_MIN_CATCH, FISH_REACH, FISH_REGROW_TICKS, FISH_TILE_FULL, fishStock, isFishShoal } from '../sim/fishing.ts';
import { castDivinePower, stepElementsTick } from '../sim/elements.ts';
import { applySculptBrush } from '../sim/terraformBrushes.ts';
import type { Tile } from '../types.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

/** A free shallow-water tile (terrain `water`, elevation 0, nothing built, no deposit), skipping any already used. */
function findShallow(w: WorldState, used: Tile[] = []): Tile {
  for (const row of w.tiles) {
    for (const t of row) {
      if (t.terrain === 'water' && t.elevation === 0 && t.structure === 'none' && t.resourceNode === 'none' && !used.includes(t)) {
        return t;
      }
    }
  }
  throw new Error('no free shallow-water tile');
}

function findLandTile(w: WorldState): Tile {
  for (const row of w.tiles) {
    for (const t of row) {
      if (t.elevation > 0 && t.terrain !== 'water' && t.structure === 'none' && t.resourceNode === 'none') return t;
    }
  }
  throw new Error('no free land tile');
}

function findDeepWater(w: WorldState): Tile {
  for (const row of w.tiles) {
    for (const t of row) {
      if (t.terrain === 'deep_water' && t.elevation === 0 && t.structure === 'none' && t.resourceNode === 'none') return t;
    }
  }
  throw new Error('no free deep-water tile');
}

/** A tile that is a plain shoal: shallow water, elevation 0, a fish node at `stock`. */
function makeShoal(t: Tile, stock = 40): Tile {
  t.terrain = 'water';
  t.elevation = 0;
  t.structure = 'none';
  t.zone = 'none';
  t.resourceNode = 'fish';
  t.resourceAmount = stock;
  return t;
}

function makeLand(t: Tile, elevation: 1 | 2 | 3 = 1): Tile {
  t.terrain = elevation === 1 ? 'grass' : elevation === 2 ? 'hill' : 'mountain';
  t.elevation = elevation;
  t.structure = 'none';
  t.zone = 'none';
  t.resourceNode = 'none';
  t.resourceAmount = 0;
  return t;
}

/** An open sea patch of shoals in a corner of the map that is clear of every capital. */
function shoalPatch(w: WorldState, x0: number, y0: number, size: number): Tile[] {
  const out: Tile[] = [];
  for (let y = y0; y < y0 + size; y++) for (let x = x0; x < x0 + size; x++) out.push(makeShoal(w.tiles[y][x], 40));
  return out;
}

const expectGone = (t: Tile): void => {
  expect(t.resourceNode).not.toBe('fish');
  expect(isFishShoal(t)).toBe(false);
};

describe('fish in the save format', () => {
  it('a fish shoal survives a save', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    const shoal = makeShoal(findShallow(w), 37);
    const empty = makeShoal(findShallow(w, [shoal]), 0);

    const loaded = WorldState.deserialize(w.serialize());
    const back = loaded.tiles[shoal.y][shoal.x];
    expect(back.resourceNode).toBe('fish');
    expect(back.resourceAmount).toBe(37);
    // A shoal fished down to nothing is still a shoal: the node is not cleared at zero, it refills.
    const backEmpty = loaded.tiles[empty.y][empty.x];
    expect(backEmpty.resourceNode).toBe('fish');
    expect(backEmpty.resourceAmount).toBe(0);
    expect(isFishShoal(backEmpty)).toBe(true);
  });

  it('fish is packed as slot 7 of the compact save, after oil', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    const kinds: Tile['resourceNode'][] = ['none', 'berries', 'timber', 'stone', 'gold_ore', 'coal', 'oil'];
    // One free land tile per land kind, so a single save shows every kind's packed slot; the shoal goes on water.
    const picked: Tile[] = [];
    for (const row of w.tiles) {
      for (const t of row) {
        if (picked.length < kinds.length && t.elevation > 0 && t.structure === 'none' && t.resourceNode === 'none') {
          t.resourceNode = kinds[picked.length];
          t.resourceAmount = 90;
          picked.push(t);
        }
      }
    }
    expect(picked.length).toBe(kinds.length);
    const shoal = makeShoal(findShallow(w), 33);
    picked.push(shoal);

    const payload = JSON.parse(w.serialize()) as {
      mapSize: number;
      packedTiles: string;
      tileExtras: Array<[number, Record<string, unknown>]>;
    };
    const raw = atob(payload.packedTiles);
    const slots = picked.map((t) => raw.charCodeAt((t.y * payload.mapSize + t.x) * PACKED_TILE_BYTES + PACKED_RESOURCE_BYTE) >> PACKED_RESOURCE_SHIFT);
    // The slot numbers below are the on-disk format, so they stay as literals: a reorder of the list must fail here.
    expect(slots).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    // Fish uses its packed slot, not the spelled-out fallback in the tile extras.
    const extras = payload.tileExtras.find(([i]) => i === shoal.y * payload.mapSize + shoal.x)?.[1];
    expect(extras?.rn).toBeUndefined();
  });

  it('a bad shoal stock is cleaned on load', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    const used: Tile[] = [];
    const next = (stock: number): Tile => {
      const t = makeShoal(findShallow(w, used), stock);
      used.push(t);
      return t;
    };
    const nan = next(Number.NaN);
    const negative = next(-5);
    const over = next(999);
    const fine = next(12);

    const loaded = WorldState.deserialize(w.serialize());
    const at = (t: Tile): Tile => loaded.tiles[t.y][t.x];
    for (const t of [nan, negative, over]) {
      expect(at(t).resourceNode).toBe('fish');
      expect(at(t).resourceAmount).toBe(FISH_TILE_FULL);
    }
    expect(at(fine).resourceNode).toBe('fish');
    expect(at(fine).resourceAmount).toBe(12);
  });

  it('a coal or oil tile whose saved stock is unreadable loads as 0, where a fish shoal loads full', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    const coal = findLandTile(w);
    coal.resourceNode = 'coal';
    coal.resourceAmount = Number.NaN;
    const oil = findLandTile(w); // the first land tile now holds coal, so this is another one
    oil.resourceNode = 'oil';
    oil.resourceAmount = Number.NaN;
    const goodCoal = findLandTile(w);
    goodCoal.resourceNode = 'coal';
    goodCoal.resourceAmount = 55;
    const shoal = makeShoal(findShallow(w), Number.NaN);

    const text = w.serialize();
    // JSON turns a NaN into null, and the packed decode now keeps that null (it used to turn it into 0 on the spot)...
    const payload = JSON.parse(text) as { mapSize: number; tileExtras: Array<[number, Record<string, unknown>]> };
    const savedStock = (t: Tile): unknown => payload.tileExtras.find(([i]) => i === t.y * payload.mapSize + t.x)?.[1].ra;
    for (const t of [coal, oil, shoal]) expect(savedStock(t)).toBeNull();

    // ...so the restore decides what a null stock means. For a coal or oil deposit it is "nothing left": 0, and the
    // deposit stays. For a fish shoal it is a damaged value, and the deliberate difference is a healthy full shoal.
    const loaded = WorldState.deserialize(text);
    const at = (t: Tile): Tile => loaded.tiles[t.y][t.x];
    expect(at(coal).resourceNode).toBe('coal');
    expect(at(coal).resourceAmount).toBe(0);
    expect(at(oil).resourceNode).toBe('oil');
    expect(at(oil).resourceAmount).toBe(0);
    expect(at(goodCoal).resourceNode).toBe('coal');
    expect(at(goodCoal).resourceAmount).toBe(55);
    expect(at(shoal).resourceNode).toBe('fish');
    expect(at(shoal).resourceAmount).toBe(FISH_TILE_FULL);
  });

  it('a fish node on land or deep water loads as none', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    const land = findLandTile(w);
    land.resourceNode = 'fish';
    land.resourceAmount = 40;
    const deep = findDeepWater(w);
    deep.resourceNode = 'fish';
    deep.resourceAmount = 40;
    // Shallow terrain that is not at sea level is not a shoal either.
    const raised = findShallow(w);
    raised.elevation = 1;
    raised.resourceNode = 'fish';
    raised.resourceAmount = 40;

    const loaded = WorldState.deserialize(w.serialize());
    for (const t of [land, deep, raised]) {
      const back = loaded.tiles[t.y][t.x];
      expect(back.resourceNode).toBe('none');
      expect(back.resourceAmount).toBe(0);
    }
  });

  it('the snapshot path used by undo keeps shoal tiles and stock', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    const shoal = makeShoal(findShallow(w), 37);
    const empty = makeShoal(findShallow(w, [shoal]), 0);

    const copy = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    copy.restoreFromSnapshot(JSON.parse(JSON.stringify(w.toSnapshot())));
    expect(copy.tiles[shoal.y][shoal.x].resourceNode).toBe('fish');
    expect(copy.tiles[shoal.y][shoal.x].resourceAmount).toBe(37);
    expect(copy.tiles[empty.y][empty.x].resourceNode).toBe('fish');
    expect(copy.tiles[empty.y][empty.x].resourceAmount).toBe(0);
  });

  it('the snapshot path cleans a bad stock and a stray node', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    const nan = makeShoal(findShallow(w), Number.NaN);
    const over = makeShoal(findShallow(w, [nan]), 999);
    const land = findLandTile(w);
    land.resourceNode = 'fish';
    land.resourceAmount = 40;

    const copy = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    // Undo restores the snapshot object itself, so a NaN is still a NaN here (no JSON in between).
    copy.restoreFromSnapshot(w.toSnapshot());
    expect(copy.tiles[nan.y][nan.x].resourceAmount).toBe(FISH_TILE_FULL);
    expect(copy.tiles[over.y][over.x].resourceAmount).toBe(FISH_TILE_FULL);
    expect(copy.tiles[land.y][land.x].resourceNode).toBe('none');
    expect(copy.tiles[land.y][land.x].resourceAmount).toBe(0);
  });

  it('an old save with no shoals loads exactly as before', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    // Whatever the map generator seeded, take it away: this is a save from before shoals existed.
    for (const row of w.tiles) {
      for (const t of row) {
        if (t.resourceNode === 'fish') {
          t.resourceNode = 'none';
          t.resourceAmount = 0;
        }
      }
    }
    const before = w.tiles.flat().map((t) => `${t.resourceNode}:${t.resourceAmount}`);
    const loaded = WorldState.deserialize(w.serialize());
    const after = loaded.tiles.flat().map((t) => `${t.resourceNode}:${t.resourceAmount}`);
    expect(after).toEqual(before);
    expect(after.some((s) => s.startsWith('fish'))).toBe(false);
  });
});

describe('the shoal helpers', () => {
  const tile = (over: Partial<Tile>): Tile =>
    ({ x: 1, y: 1, terrain: 'water', elevation: 0, resourceNode: 'fish', resourceAmount: 30, structure: 'none', ...over }) as Tile;

  it('the numbers are the ones the later tasks build on', () => {
    expect(FISH_TILE_FULL).toBe(60);
    expect(FISH_MIN_CATCH).toBe(3);
    expect(FISH_REACH).toBe(16);
    expect(FISH_REGROW_TICKS).toBe(6);
  });

  it('isFishShoal is true only on shallow water at elevation 0', () => {
    expect(isFishShoal(tile({}))).toBe(true);
    expect(isFishShoal(tile({ resourceAmount: 0 }))).toBe(true); // a fished-out shoal is still a shoal
    expect(isFishShoal(tile({ terrain: 'deep_water' }))).toBe(false);
    expect(isFishShoal(tile({ terrain: 'sand', elevation: 1 }))).toBe(false);
    expect(isFishShoal(tile({ terrain: 'grass', elevation: 1 }))).toBe(false);
    expect(isFishShoal(tile({ elevation: 1 }))).toBe(false);
    expect(isFishShoal(tile({ resourceNode: 'none' }))).toBe(false);
    expect(isFishShoal(tile({ resourceNode: 'oil' }))).toBe(false);
  });

  it('fishStock is the stock held to 0..FISH_TILE_FULL', () => {
    expect(fishStock(tile({ resourceAmount: 37 }))).toBe(37);
    expect(fishStock(tile({ resourceAmount: 0 }))).toBe(0);
    expect(fishStock(tile({ resourceAmount: -5 }))).toBe(0);
    expect(fishStock(tile({ resourceAmount: 999 }))).toBe(FISH_TILE_FULL);
    expect(fishStock(tile({ resourceAmount: Number.NaN }))).toBe(0);
  });
});

describe('a shoal never outlives its shallow water', () => {
  // One world for the whole group (a world takes ~0.4 s to build); each test works in its own 20-tile band of sea, in a
  // corner of the map that is clear of every capital, so the tests cannot see each other.
  let shared: WorldState;
  let band = 0;
  beforeAll(() => {
    // Seed 7 on purpose: the bands (x = 12 + 24 n, y = 20 to about 35) were laid out against this seed's map. Its capitals
    // are at (49,137), (189,61) and (189,195), and the brushes read the terrain around each patch, so another seed or a
    // map generator change can put a capital, city or hazard beside a band and break this group for a reason that is not fish.
    shared = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    shared.infiniteMana = true; // the terraform tools then run without costing faith
  });
  const BAND_Y = 20;
  /** The next free band: the world, and the corner (CX, CY) of a patch of sea the test may rebuild freely. */
  const nextBand = (): { w: WorldState; CX: number; CY: number } => {
    const i = band++;
    return { w: shared, CX: 12 + i * 24, CY: BAND_Y };
  };

  it('Raise Land lifts a shoal to sand and clears the node and the amount', () => {
    const { w, CX, CY } = nextBand();
    const t = makeShoal(w.tiles[CY][CX], 40);
    expect(w.applyToolToTiles('raise_land', [{ x: CX, y: CY }]).appliedCount).toBe(1);
    expect(t.elevation).toBe(1);
    expect(t.terrain).toBe('sand');
    expectGone(t);
    expect(t.resourceAmount).toBe(0);
  });

  it('Lower Land turns a shoal into deep water and clears it', () => {
    const { w, CX, CY } = nextBand();
    const t = makeShoal(w.tiles[CY][CX], 40);
    expect(w.applyToolToTiles('lower_land', [{ x: CX, y: CY }]).appliedCount).toBe(1);
    expect(t.terrain).toBe('deep_water');
    expectGone(t);
    expect(t.resourceAmount).toBe(0);
  });

  it('Level Terrain to a land height fills a shoal and clears it', () => {
    const { w, CX, CY } = nextBand();
    const anchor = makeLand(w.tiles[CY][CX], 1);
    const t = makeShoal(w.tiles[CY][CX + 1], 40);
    // The first tile of the drag sets the height: a one-level anchor grades the shoal up to land.
    expect(w.applyToolToTiles('level_terrain', [{ x: anchor.x, y: anchor.y }, { x: t.x, y: t.y }]).appliedCount).toBe(1);
    expect(t.elevation).toBe(1);
    expect(t.terrain).not.toBe('water');
    expectGone(t);
    expect(t.resourceAmount).toBe(0);
  });

  it('Smooth Hillside Slopes that raise a shoal to a beach or a hill clear it', () => {
    const { w, CX, CY } = nextBand();
    // Four one-level neighbours average a sea-level tile up to level 1; four level-3 neighbours up to level 2.
    const low = makeShoal(w.tiles[CY][CX], 40);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) makeLand(w.tiles[CY + dy][CX + dx], 1);
    const high = makeShoal(w.tiles[CY + 10][CX], 40);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) makeLand(w.tiles[CY + 10 + dy][CX + dx], 3);
    expect(w.applyToolToTiles('smooth_slope', [{ x: low.x, y: low.y }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('smooth_slope', [{ x: high.x, y: high.y }]).appliedCount).toBe(1);
    expect(low.elevation).toBe(1);
    expect(high.elevation).toBe(2);
    for (const t of [low, high]) {
      expectGone(t);
      expect(t.resourceAmount).toBe(0);
    }
  });

  it('the settle brush (water to sand at elevation 1) clears a shoal', () => {
    const { w, CX, CY } = nextBand();
    // Beach brush: a shoal beside land fills in as sand.
    const beachShoal = makeShoal(w.tiles[CY][CX], 40);
    makeLand(w.tiles[CY][CX - 1], 1);
    const beach = applySculptBrush({ tiles: w.tiles }, 'beach', [{ x: CX, y: CY }], { radius: 1, strength: 1 });
    expect(beach.changed).toBeGreaterThan(0);
    expect(beachShoal.terrain).toBe('sand');
    expect(beachShoal.elevation).toBe(1);
    expectGone(beachShoal);
    expect(beachShoal.resourceAmount).toBe(0);

    // Cliff brush at the lowest strength lifts the sea floor one step.
    const cliffShoal = makeShoal(w.tiles[CY + 10][CX], 40);
    const cliff = applySculptBrush({ tiles: w.tiles }, 'cliff', [{ x: CX, y: CY + 10 }], { radius: 1, strength: 0.05 });
    expect(cliff.changed).toBeGreaterThan(0);
    expect(cliffShoal.elevation).toBeGreaterThan(0);
    expectGone(cliffShoal);
    expect(cliffShoal.resourceAmount).toBe(0);
  });

  it('the Beach tool (terra_beach) turns a shoal into sand and clears the node and the amount', () => {
    const { w, CX, CY } = nextBand();
    const t = makeShoal(w.tiles[CY][CX], 40);
    // A different code path from the sculpt brushes above: the terraform tool reclaims shallow water as a level-1 beach.
    expect(w.applyToolToTiles('terra_beach', [{ x: CX, y: CY }]).appliedCount).toBe(1);
    expect(t.elevation).toBe(1);
    expect(t.terrain).toBe('sand');
    expectGone(t);
    expect(t.resourceAmount).toBe(0);
  });

  it('a river carved through a shoal into deep water takes the shoal away', () => {
    const { w, CX, CY } = nextBand();
    const patch = shoalPatch(w, CX, CY, 15);
    const res = applySculptBrush({ tiles: w.tiles }, 'river', [{ x: CX + 7, y: CY + 7 }], { radius: 4, strength: 1 });
    expect(res.changed).toBeGreaterThan(0);
    const deep = patch.filter((t) => t.terrain === 'deep_water');
    expect(deep.length).toBeGreaterThan(0);
    for (const t of deep) {
      expect(t.resourceNode).toBe('none');
      expect(t.resourceAmount).toBe(0);
    }
    // The shallows the river left alone keep their fish.
    for (const t of patch.filter((p) => p.terrain === 'water')) expect(isFishShoal(t)).toBe(true);
  });

  it('a volcano that scorches or floods a shoal with lava takes the shoal away', () => {
    const { w, CX, CY } = nextBand();
    const centre = makeLand(w.tiles[CY][CX], 1);
    const lavaRing = makeShoal(w.tiles[CY][CX + 1], 40); // inside the lava ring
    const scorchRing = makeShoal(w.tiles[CY][CX + 2], 40); // inside the scorched ring
    expect(castDivinePower(w, 'volcano', { x: centre.x, y: centre.y }).triggered).toBe(true);
    expect(lavaRing.terrain).toBe('lava');
    expect(scorchRing.terrain).toBe('scorched');
    for (const t of [lavaRing, scorchRing]) {
      expectGone(t);
      expect(t.resourceAmount).toBe(0);
    }
  });

  it('lava that cools into rock where it meets the sea takes the shoal away', () => {
    const { w, CX, CY } = nextBand();
    const seam = w as unknown as { rng: () => number };
    const realRng = seam.rng;
    seam.rng = () => 0.1; // every spread chance succeeds
    try {
      const lava = makeLand(w.tiles[CY][CX], 2);
      lava.terrain = 'lava';
      lava.lavaAge = 12;
      const shoal = makeShoal(w.tiles[CY][CX + 1], 40);
      for (let i = 0; i < 4 && shoal.elevation === 0; i++) stepElementsTick(w);
      expect(shoal.elevation).toBeGreaterThan(0);
      expect(shoal.terrain).not.toBe('water');
      expectGone(shoal);
    } finally {
      seam.rng = realRng;
    }
  });

  it('levelling or painting the water around a shoal keeps it', () => {
    const { w, CX, CY } = nextBand();
    const patch = shoalPatch(w, CX, CY, 7);
    const centre = w.tiles[CY + 3][CX + 3];
    // Level Terrain anchored on open water leaves sea-level tiles as they are.
    w.applyToolToTiles('level_terrain', [{ x: centre.x, y: centre.y }, { x: centre.x + 1, y: centre.y }]);
    // Carve River over water changes nothing there.
    w.applyToolToTiles('carve_river', [{ x: centre.x, y: centre.y }]);
    // The smooth and beach brushes never turn open sea into land.
    applySculptBrush({ tiles: w.tiles }, 'smooth', [{ x: centre.x, y: centre.y }], { radius: 3, strength: 1 });
    applySculptBrush({ tiles: w.tiles }, 'beach', [{ x: centre.x, y: centre.y }], { radius: 3, strength: 1 });
    for (const t of patch) {
      expect(isFishShoal(t)).toBe(true);
      expect(t.resourceAmount).toBe(40);
    }
  });
});
