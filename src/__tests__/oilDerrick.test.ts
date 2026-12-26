/**
 * The Oil Derrick: a decree building that stands only on an oil field and keeps the field under it. Oil fields sit on
 * lowland, exactly where cities grow, so every other builder (zoning, merged lots, the Mill / Mine and Coal Mine
 * decrees, villagers, the computer civs' site picks) must leave a field alone. This file covers placement and
 * protection only; the pumping, the sale and the refinery come in their own tests.
 *
 * Small hand-made arenas on a `living_pantheon` world with no rivals, plus one seeded rival run.
 */
import { describe, expect, it } from 'vitest';
import { processZonesForCiv, stepCivilizationsTick } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import {
  OIL_DERRICK_DRAIN_PER_TICK,
  OIL_DERRICK_YIELD_PER_TICK,
  STRUCTURE_DEFS,
  TOOL_DEFS,
  ZONE_REDEVELOPABLE_STRUCTURES,
  getStructureZoneCategory,
  isSizableDecreeTool,
} from '../sim/constants.ts';
import { invalidateDesirabilityCache } from '../sim/desirability.ts';
import { WorldState } from '../sim/engine.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';
import {
  COAL_MINE_NEEDS_SEAM_MESSAGE,
  COAL_SEAM_PROTECTED_MESSAGE,
  OIL_DERRICK_NEEDS_FIELD_MESSAGE,
  OIL_FIELD_PROTECTED_MESSAGE,
  isOilField,
  isOilToolVisible,
  isReservedDeposit,
} from '../sim/mineSites.ts';
import { ALL_SMART_TOOLS, getToolMinEra, recommendSmartToolForTile } from '../sim/smartTools.ts';
import { applySculptBrush } from '../sim/terraformBrushes.ts';
import { isVillagerWorkSite } from '../sim/units.ts';
import type { Civilization, StructureType, Tile } from '../types.ts';

const REPO_ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname);
const SEED = 2026;
const A0 = 30;
const A1 = 70;
const HALL = 50;
const FIELD_TONS = 200;

/** A flat, empty, owned arena for the player, with a finished town hall in the middle so the income step runs. */
function arena(): { w: WorldState; me: Civilization } {
  const w = cachedWorldFromKey('oil-derrick:living_pantheon:2026:norivals', () => new WorldState('living_pantheon', SEED, false, { rivals: false }));
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const me = w.getChosenCiv();
  for (let y = A0; y < A1; y++) {
    for (let x = A0; x < A1; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.ownerCivId = me.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.districtId = null;
    }
  }
  const hall = w.tiles[HALL][HALL];
  hall.structure = 'town_hall';
  hall.hp = hall.maxHp = 500;
  me.capital = { x: HALL, y: HALL };
  me.cities = [{ x: HALL, y: HALL }];
  me.era = 2;
  me.oil = 0;
  return { w, me };
}

function set(t: Tile, over: Partial<Tile>): Tile {
  Object.assign(t, over);
  return t;
}

/** Lays an oil field of `amount` tons on a bare lowland tile. */
function field(w: WorldState, x: number, y: number, amount = FIELD_TONS): Tile {
  return set(w.tiles[y][x], { terrain: 'grass', elevation: 1, resourceNode: 'oil', resourceAmount: amount });
}

/** A finished Oil Derrick, placed with the real decree, on a fresh field. */
function derrickOnField(w: WorldState, x: number, y: number, amount = FIELD_TONS): Tile {
  field(w, x, y, amount);
  expect(w.applyToolToTiles('civ_oil_derrick', [{ x, y }]).appliedCount).toBe(1);
  const t = w.tiles[y][x];
  t.buildProgress = 100;
  return t;
}

function put(world: WorldState, civ: Civilization, x: number, y: number, st: StructureType, extra: Partial<Tile> = {}): Tile {
  const t = world.tiles[y][x];
  t.structure = st;
  t.buildProgress = 100;
  t.level = 2;
  t.ownerCivId = civ.id;
  t.builtYear = 5;
  Object.assign(t, extra);
  return t;
}

describe('the deposit predicates', () => {
  it('an oil field is an oil field wherever it lies, and coal and oil are both reserved', () => {
    const { w } = arena();
    const t = w.tiles[40][40];
    expect(isOilField(set(t, { terrain: 'grass', resourceNode: 'oil' }))).toBe(true);
    expect(isOilField(set(t, { terrain: 'sand', resourceNode: 'oil' }))).toBe(true);
    expect(isOilField(set(t, { resourceNode: 'coal' }))).toBe(false);
    expect(isOilField(set(t, { resourceNode: 'stone' }))).toBe(false);
    expect(isReservedDeposit({ resourceNode: 'oil' })).toBe(true);
    expect(isReservedDeposit({ resourceNode: 'coal' })).toBe(true);
    expect(isReservedDeposit({ resourceNode: 'stone' })).toBe(false);
    expect(isReservedDeposit({ resourceNode: 'gold_ore' })).toBe(false);
    expect(isReservedDeposit({ resourceNode: 'none' })).toBe(false);
  });
});

describe('the Oil Derrick decree: where it may stand', () => {
  it('is an Age II industrial building with a tool, and costs no oil', () => {
    const def = STRUCTURE_DEFS.oil_derrick;
    expect(def.label).toBe('Oil Derrick');
    expect(def.minEra).toBe(2);
    expect([def.woodCost, def.stoneCost, def.goldCost, def.maxHp, def.housing, def.territoryRadius]).toEqual([
      16, 8, 20, 150, 0, 2,
    ]);
    expect(getStructureZoneCategory('oil_derrick')).toBe('industrial');
    expect(Object.keys(def)).not.toContain('oilCost');
    expect(TOOL_DEFS.civ_oil_derrick.category).toBe('decree');
    expect(TOOL_DEFS.civ_oil_derrick.label).toBe('Decree: Oil Derrick');
    expect(TOOL_DEFS.civ_oil_derrick.shortLabel).toBe('Oil Derrick');
    expect(isSizableDecreeTool('civ_oil_derrick')).toBe(false);
    expect(ZONE_REDEVELOPABLE_STRUCTURES.has('oil_derrick')).toBe(false); // zoning must never replace it and erase the field
    expect(ALL_SMART_TOOLS).toContain('civ_oil_derrick');
  });

  it('the summary quotes the real pumping rate, which is also what the field loses', () => {
    expect(STRUCTURE_DEFS.oil_derrick.summary).toContain(`${OIL_DERRICK_YIELD_PER_TICK} tons a tick`);
    expect(OIL_DERRICK_YIELD_PER_TICK).toBe(OIL_DERRICK_DRAIN_PER_TICK);
    expect(STRUCTURE_DEFS.oil_derrick.summary).toMatch(/^Pumps oil from an oil field, 3 tons a tick, until the field runs dry\. Oil sells for gold\.$/);
  });

  it('the tile suggestion offers the Oil Derrick only from Age II, and the toolbar locks it until then', () => {
    const oil = { structure: 'none', resourceNode: 'oil', terrain: 'grass', fertility: 30 } as Tile;
    expect(getToolMinEra('civ_oil_derrick')).toBe(2);
    const early = recommendSmartToolForTile(oil, 1);
    expect(early.tool).not.toBe('civ_oil_derrick');
    const later = recommendSmartToolForTile(oil, 2);
    expect(later.tool).toBe('civ_oil_derrick');
    expect(later.label).toBe('🛢️ Build Oil Derrick');
    expect(later.reason).toBe('Oil field — place an Oil Derrick to pump oil you can sell for gold.');
  });

  it('needs Age II, and costs wood, stone and gold but never any oil', () => {
    const { w, me } = arena();
    w.infiniteMana = false;
    me.wood = 100;
    me.stone = 100;
    me.gold = 100;
    me.oil = 0;
    field(w, 40, 40);
    me.era = 1;
    const early = w.applyToolToTiles('civ_oil_derrick', [{ x: 40, y: 40 }]);
    expect(early.appliedCount).toBe(0);
    expect(early.reason).toMatch(/Reach/);
    me.era = 2;
    expect(w.applyToolToTiles('civ_oil_derrick', [{ x: 40, y: 40 }]).appliedCount).toBe(1);
    expect(100 - me.wood).toBe(16);
    expect(100 - me.stone).toBe(8);
    expect(100 - me.gold).toBe(20);
    expect(me.oil).toBe(0);
  });

  it('only an oil field takes it: bare grass, a coal seam and a stone node are refused with a plain message', () => {
    const { w } = arena();
    set(w.tiles[40][40], { terrain: 'grass', elevation: 1 });
    set(w.tiles[40][42], { terrain: 'hill', elevation: 2, resourceNode: 'coal', resourceAmount: 120 });
    set(w.tiles[40][44], { terrain: 'hill', elevation: 2, resourceNode: 'stone', resourceAmount: 120 });
    for (const x of [40, 42, 44]) {
      const out = w.applyToolToTiles('civ_oil_derrick', [{ x, y: 40 }]);
      expect(out.appliedCount).toBe(0);
      expect(out.reason).toBe(OIL_DERRICK_NEEDS_FIELD_MESSAGE);
      expect(w.tiles[40][x].structure).toBe('none');
    }
    expect(OIL_DERRICK_NEEDS_FIELD_MESSAGE).toBe('An Oil Derrick needs an oil field: open the Resources map layer to find one.');
    expect(OIL_DERRICK_NEEDS_FIELD_MESSAGE).not.toMatch(/resourceNode|isOilField|undefined/);

    // The same refusal reaches the placement preview.
    const preview = w.previewToolDetails('civ_oil_derrick', [{ x: 40, y: 40 }]);
    expect(preview.validTiles).toBe(0);
    expect(preview.label).toBe(OIL_DERRICK_NEEDS_FIELD_MESSAGE);
  });

  it('an oil field takes it, and the field and its amount stay under the derrick', () => {
    const { w, me } = arena();
    field(w, 40, 40, 123);
    const preview = w.previewToolDetails('civ_oil_derrick', [{ x: 40, y: 40 }]);
    expect(preview.validTiles).toBe(1);
    expect(preview.label).toBe('Oil Derrick');
    const out = w.applyToolToTiles('civ_oil_derrick', [{ x: 40, y: 40 }]);
    expect(out.appliedCount).toBe(1);
    const t = w.tiles[40][40];
    expect(t.structure).toBe('oil_derrick');
    expect(t.ownerCivId).toBe(me.id);
    expect(t.zone).toBe('industrial');
    expect(t.resourceNode).toBe('oil');
    expect(t.resourceAmount).toBe(123);
  });

  it('a drag over a patch builds a derrick on every field in it and skips the other tiles', () => {
    const { w } = arena();
    field(w, 40, 40);
    field(w, 42, 41);
    set(w.tiles[41][41], { terrain: 'hill', elevation: 2, resourceNode: 'coal', resourceAmount: 100 });
    const drag = [40, 41, 42].flatMap((x) => [40, 41].map((y) => ({ x, y })));
    expect(w.applyToolToTiles('civ_oil_derrick', drag).appliedCount).toBe(2);
    expect(drag.filter(({ x, y }) => w.tiles[y][x].structure === 'oil_derrick')).toEqual([
      { x: 40, y: 40 },
      { x: 42, y: 41 },
    ]);
    expect(w.tiles[41][41].structure).toBe('none'); // the coal seam is not touched
  });

  it('the Mill / Mine and Coal Mine decrees refuse an oil field, and the field is untouched', () => {
    const { w } = arena();
    const f = field(w, 40, 40);
    for (const tool of ['civ_industry', 'civ_coal_mine'] as const) {
      const out = w.applyToolToTiles(tool, [{ x: 40, y: 40 }]);
      expect(out.appliedCount, tool).toBe(0);
      expect(out.reason, tool).toBe(OIL_FIELD_PROTECTED_MESSAGE);
      expect(f.structure, tool).toBe('none');
      expect(f.resourceNode, tool).toBe('oil');
      expect(f.resourceAmount, tool).toBe(FIELD_TONS);
    }
    // A drag that holds both a seam and a field: the Mill / Mine decree names the first deposit it meets, builds nothing.
    set(w.tiles[40][42], { terrain: 'hill', elevation: 2, resourceNode: 'coal', resourceAmount: 100 });
    const mixed = w.applyToolToTiles('civ_industry', [{ x: 42, y: 40 }, { x: 40, y: 40 }]);
    expect(mixed.appliedCount).toBe(0);
    expect(mixed.reason).toBe(COAL_SEAM_PROTECTED_MESSAGE);
    // The Coal Mine decree still digs a seam in a drag that also crosses a field, and the field is left alone.
    expect(w.applyToolToTiles('civ_coal_mine', [{ x: 40, y: 40 }, { x: 42, y: 40 }]).appliedCount).toBe(1);
    expect(f.structure).toBe('none');
    // Coal still gives its own message with no oil about.
    set(w.tiles[44][44], { terrain: 'hill', elevation: 2 });
    expect(w.applyToolToTiles('civ_coal_mine', [{ x: 44, y: 44 }]).reason).toBe(COAL_MINE_NEEDS_SEAM_MESSAGE);
    // "use the Oil Derrick decree" must match the button the player can press ("Decree: Oil Derrick")
    const decreeName = TOOL_DEFS.civ_oil_derrick.label.replace(/^Decree: /, '');
    expect(OIL_FIELD_PROTECTED_MESSAGE).toContain(`${decreeName} decree`);
  });
});

describe('the field under the derrick', () => {
  it('any other building still erases the field, as before', () => {
    const { w } = arena();
    field(w, 40, 40);
    expect(w.applyToolToTiles('civ_workshop', [{ x: 40, y: 40 }]).appliedCount).toBe(1);
    expect(w.tiles[40][40].structure).toBe('workshop');
    expect(w.tiles[40][40].resourceNode).toBe('none');
    expect(w.tiles[40][40].resourceAmount).toBe(0);
  });

  it('demolishing a derrick leaves what is left of the field, and it can be pumped again', () => {
    const { w } = arena();
    derrickOnField(w, 40, 40, 88);
    expect(w.applyToolToTiles('smite_clear', [{ x: 40, y: 40 }]).appliedCount).toBeGreaterThan(0);
    const t = w.tiles[40][40];
    expect(t.structure).toBe('none');
    expect(t.resourceNode).toBe('oil');
    expect(t.resourceAmount).toBe(88);
    expect(w.applyToolToTiles('civ_oil_derrick', [{ x: 40, y: 40 }]).appliedCount).toBe(1);
  });
});

describe('zoning, merged lots and the computer civs leave oil fields alone', () => {
  it('builds the empty lots around a field but never on it, alone or inside a merged lot', () => {
    const world = new WorldState('living_pantheon', 9301);
    world.infiniteMana = true;
    world.paceYear = 20;
    const civ = world.getChosenCiv();
    civ.autoBuild = false;
    civ.era = 3;
    civ.population = 1200;
    civ.residents = 1200;
    civ.gold = 20_000;
    civ.food = 10_000;
    for (let y = 30; y < 80; y++) {
      for (let x = 30; x < 80; x++) {
        Object.assign(world.tiles[y][x], {
          elevation: 1,
          terrain: 'grass',
          moisture: 75,
          fertility: 50,
          structure: 'none',
          zone: 'none',
          zoneDensity: 1,
          multiTileOrigin: null,
          multiTileSize: null,
          ownerCivId: civ.id,
          historic: false,
          buildProgress: 0,
          blightLevel: 0,
          vacantSince: undefined,
          resourceNode: 'none',
          resourceAmount: 0,
        });
      }
    }
    put(world, civ, 40, 38, 'town_hall');
    put(world, civ, 42, 38, 'power_plant');
    put(world, civ, 43, 38, 'market');
    put(world, civ, 44, 38, 'hospital');
    put(world, civ, 46, 38, 'police_station');
    put(world, civ, 48, 38, 'fire_station');
    put(world, civ, 50, 38, 'university');
    for (let dx = -1; dx <= 20; dx++) {
      put(world, civ, 40 + dx, 39, 'road', { roadStyle: 'street', waterPipe: true });
      put(world, civ, 40 + dx, 43, 'road', { roadStyle: 'street', waterPipe: true });
    }
    // Three rows of zoned lots between the two streets, with a field in the middle of each stretch.
    const fields: Tile[] = [];
    for (let y = 40; y <= 42; y++) {
      for (let x = 40; x <= 59; x++) {
        const zone = y === 40 ? 'residential' : y === 41 ? 'commercial' : 'industrial';
        Object.assign(world.tiles[y][x], { zone, zoneDensity: 1 });
      }
    }
    for (const [x, y] of [[44, 40], [50, 41], [55, 42], [45, 42]] as const) {
      const t = world.tiles[y][x];
      t.resourceNode = 'oil';
      t.resourceAmount = FIELD_TONS;
      fields.push(t);
    }
    evaluateCitySystems(world);

    for (let tick = 0; tick < 120; tick++) {
      world.totalTicks = tick;
      invalidateDesirabilityCache();
      processZonesForCiv(world, civ, { residential: 90, commercial: 90, industrial: 90 });
    }

    // Not vacuous: the zoned ground that is not a field did grow.
    let built = 0;
    for (let y = 40; y <= 42; y++) {
      for (let x = 40; x <= 59; x++) {
        if (world.tiles[y][x].resourceNode !== 'oil' && world.tiles[y][x].structure !== 'none') built++;
      }
    }
    expect(built).toBeGreaterThan(20);
    for (const t of fields) {
      expect(t.structure, `structure at ${t.x},${t.y}`).toBe('none');
      expect(t.resourceNode).toBe('oil');
      expect(t.resourceAmount).toBe(FIELD_TONS);
    }
  });

  it('a merged lot never swallows an oil field: dense lots grow around fields without covering one', () => {
    const world = new WorldState('living_pantheon', 9302);
    world.infiniteMana = true;
    world.paceYear = 40;
    const civ = world.getChosenCiv();
    civ.autoBuild = false;
    civ.era = 3;
    civ.population = 6000;
    civ.residents = 6000;
    civ.gold = 200_000;
    civ.food = 100_000;
    for (let y = 30; y < 80; y++) {
      for (let x = 30; x < 80; x++) {
        Object.assign(world.tiles[y][x], {
          elevation: 1,
          terrain: 'grass',
          moisture: 75,
          fertility: 50,
          structure: 'none',
          zone: 'none',
          zoneDensity: 1,
          multiTileOrigin: null,
          multiTileSize: null,
          ownerCivId: civ.id,
          historic: false,
          buildProgress: 0,
          blightLevel: 0,
          vacantSince: undefined,
          resourceNode: 'none',
          resourceAmount: 0,
        });
      }
    }
    put(world, civ, 40, 36, 'town_hall');
    put(world, civ, 42, 36, 'power_plant');
    put(world, civ, 43, 36, 'market');
    put(world, civ, 44, 36, 'hospital');
    put(world, civ, 46, 36, 'police_station');
    put(world, civ, 48, 36, 'fire_station');
    put(world, civ, 50, 36, 'university');
    for (let dx = -1; dx <= 24; dx++) {
      put(world, civ, 40 + dx, 37, 'road', { roadStyle: 'street', waterPipe: true });
      put(world, civ, 40 + dx, 46, 'road', { roadStyle: 'street', waterPipe: true });
    }
    // Eight rows of high-density zoned lots between two streets: room for 2x1, 2x2 and slab parcels. A field sits on
    // every fifth column of every other row, so a merged parcel has plenty of fields to swallow if nothing stops it.
    const fields: Tile[] = [];
    for (let y = 38; y <= 45; y++) {
      for (let x = 40; x <= 63; x++) {
        Object.assign(world.tiles[y][x], { zone: y < 42 ? 'residential' : 'commercial', zoneDensity: 3 });
        if (x % 5 === 2 && y % 2 === 0) {
          world.tiles[y][x].resourceNode = 'oil';
          world.tiles[y][x].resourceAmount = FIELD_TONS;
          fields.push(world.tiles[y][x]);
        }
      }
    }
    evaluateCitySystems(world);
    for (let tick = 0; tick < 200; tick++) {
      world.totalTicks = tick;
      invalidateDesirabilityCache();
      processZonesForCiv(world, civ, { residential: 95, commercial: 95, industrial: 95 });
    }

    // Not vacuous: parcels of more than one tile really were merged in this block.
    let merged = 0;
    for (let y = 38; y <= 45; y++) {
      for (let x = 40; x <= 63; x++) {
        const t = world.tiles[y][x];
        if (t.multiTileOrigin !== null && t.structure !== 'none') merged++;
      }
    }
    expect(merged).toBeGreaterThan(10);
    for (const t of fields) {
      expect(t.structure, `structure at ${t.x},${t.y}`).toBe('none');
      expect(t.multiTileOrigin, `lot over ${t.x},${t.y}`).toBeNull();
      expect(t.resourceNode).toBe('oil');
      expect(t.resourceAmount).toBe(FIELD_TONS);
    }
  });

  it('a rival building out a city strewn with oil fields builds around them, erases none and builds no derrick', () => {
    const world = new WorldState('living_pantheon', 4343);
    world.infiniteMana = true;
    const player = world.getChosenCiv();
    player.autoBuild = false; // only the rivals build; the player's own city is not what is under test
    const rival = world.civs.find((c) => c.id !== player.id && c.isAlive && c.capital)!;
    const cap = rival.capital!;
    // Fields on every second dry tile around the rival's capital: any site the AI picks has a field next to it or under it.
    const fields: Tile[] = [];
    for (let y = cap.y - 10; y <= cap.y + 10; y++) {
      for (let x = cap.x - 10; x <= cap.x + 10; x++) {
        const t = world.tiles[y]?.[x];
        if (!t || (x + y) % 2 !== 0 || t.structure !== 'none' || t.resourceNode !== 'none') continue;
        if (t.elevation < 1 || t.elevation > 2 || t.terrain === 'lava') continue;
        t.resourceNode = 'oil';
        t.resourceAmount = FIELD_TONS;
        fields.push(t);
      }
    }
    expect(fields.length).toBeGreaterThan(30);
    for (let tick = 1; tick <= 150; tick++) {
      world.totalTicks = tick;
      stepCivilizationsTick(world);
    }
    // Not vacuous: the rival really did build in the fielded ground.
    let built = 0;
    for (let y = cap.y - 12; y <= cap.y + 12; y++) {
      for (let x = cap.x - 12; x <= cap.x + 12; x++) {
        const t = world.tiles[y]?.[x];
        if (t && t.ownerCivId === rival.id && t.structure !== 'none' && t.resourceNode !== 'oil') built++;
      }
    }
    expect(built).toBeGreaterThan(10);
    // Transport and oil derricks may sit on oil fields; non-derrick buildings may never erase one.
    const allowedOnField = new Set<StructureType>(['road', 'highway_ramp', 'oil_derrick']);
    for (const t of fields) {
      if (allowedOnField.has(t.structure)) {
        if (t.structure === 'oil_derrick') {
          expect(t.resourceNode === 'oil' || t.resourceAmount === 0, `field at ${t.x},${t.y}`).toBe(true);
        } else {
          expect(t.resourceNode, `field at ${t.x},${t.y}`).toBe('oil');
        }
        continue;
      }
      expect(t.structure, `structure at ${t.x},${t.y}`).toBe('none');
      expect(t.resourceNode, `field at ${t.x},${t.y}`).toBe('oil');
      expect(t.resourceAmount).toBe(FIELD_TONS);
    }
  }, 120_000);
});

describe('villagers never walk to or gather from oil', () => {
  function workerAt(w: WorldState, me: Civilization, x: number, y: number): ReturnType<WorldState['spawnUnit']> {
    return w.spawnUnit({
      role: 'villager',
      civId: me.id,
      x: x + 0.5,
      y: y + 0.5,
      tx: x + 0.5,
      ty: y + 0.5,
      state: 'work',
      stateTimer: 0,
      homeX: HALL,
      homeY: HALL,
      carryType: 'none',
      carryAmount: 0,
      hp: 40,
      maxHp: 40,
      attack: 0,
      cooldown: 0,
      era: 1,
      animPhase: 0,
    });
  }

  it('a bare field and the field under a standing derrick are not work sites; other nodes still are', () => {
    const { w, me } = arena();
    const bare = field(w, 40, 40);
    const derrick = derrickOnField(w, 42, 40);
    expect(isVillagerWorkSite(w, me, bare, false)).toBe(false);
    expect(isVillagerWorkSite(w, me, derrick, false)).toBe(false);
    expect(isVillagerWorkSite(w, me, derrick, true)).toBe(false);
    // Controls: the same ground with another deposit is a work site.
    const stone = set(w.tiles[40][44], { terrain: 'hill', elevation: 2, resourceNode: 'stone', resourceAmount: 90 });
    const berries = set(w.tiles[40][46], { resourceNode: 'berries', resourceAmount: 40 });
    expect(isVillagerWorkSite(w, me, stone, false)).toBe(true);
    expect(isVillagerWorkSite(w, me, berries, false)).toBe(true);
  });

  it('a villager standing on a field, bare or under a derrick, takes nothing off it and carries nothing home', () => {
    const { w, me } = arena();
    // Control: the same harvest on a bare stone node does take 5 off the node and carries stone home.
    set(w.tiles[44][44], { terrain: 'hill', elevation: 2, resourceNode: 'stone', resourceAmount: 90 });
    const stoneWorker = workerAt(w, me, 44, 44);
    w.stepRealtime(0.1);
    expect(w.tiles[44][44].resourceAmount).toBe(85);
    expect(stoneWorker.carryType).toBe('stone');

    const bare = field(w, 40, 40, 90);
    const derrick = derrickOnField(w, 42, 40, 120);
    const onBare = workerAt(w, me, 40, 40);
    const onDerrick = workerAt(w, me, 42, 40);
    w.stepRealtime(0.1);
    expect(bare.resourceNode).toBe('oil');
    expect(bare.resourceAmount).toBe(90);
    expect(derrick.resourceNode).toBe('oil');
    expect(derrick.resourceAmount).toBe(120);
    for (const worker of [onBare, onDerrick]) {
      expect(worker.carryType).toBe('none');
      expect(worker.carryAmount).toBe(0);
      expect(worker.state).not.toBe('return');
    }
  });
});

describe('terraforming an oil field', () => {
  /** A 9x9 block of one level around (36, 36) with `centre` set on its middle tile, smoothed there; the result is read back into `centre`. */
  function smoothAround(centre: Tile, plateau: 1 | 2): void {
    const { w } = arena();
    for (let y = 32; y <= 40; y++) {
      for (let x = 32; x <= 40; x++) {
        const t = w.tiles[y][x];
        t.elevation = plateau;
        t.terrain = plateau === 2 ? 'hill' : 'grass';
      }
    }
    Object.assign(w.tiles[36][36], centre);
    applySculptBrush({ tiles: w.tiles }, 'smooth', [{ x: 36, y: 36 }], { radius: 3, strength: 1 });
    Object.assign(centre, w.tiles[36][36]);
  }

  it('raising a field to a hill clears it', () => {
    const t = { elevation: 1, terrain: 'grass', resourceNode: 'oil', resourceAmount: FIELD_TONS } as Tile;
    smoothAround(t, 2);
    expect(t.elevation).toBe(2);
    expect(t.terrain).toBe('hill');
    expect(t.resourceNode).not.toBe('oil'); // the hill may grow rock of its own; the field is gone
  });

  it('levelling ground that holds a field keeps it', () => {
    const t = { elevation: 2, terrain: 'hill', resourceNode: 'oil', resourceAmount: FIELD_TONS } as Tile;
    smoothAround(t, 1);
    expect(t.elevation).toBe(1);
    expect(t.resourceNode).toBe('oil');
    expect(t.resourceAmount).toBe(FIELD_TONS);
  });

  it('a derrick is never terraformed (the brush skips built tiles), so its field stays', () => {
    const { w } = arena();
    for (let y = 32; y <= 40; y++) for (let x = 32; x <= 40; x++) set(w.tiles[y][x], { elevation: 2, terrain: 'hill' });
    const t = derrickOnField(w, 36, 36, 99);
    set(t, { elevation: 1, terrain: 'grass' });
    applySculptBrush({ tiles: w.tiles }, 'smooth', [{ x: 36, y: 36 }], { radius: 3, strength: 1 });
    expect(t.structure).toBe('oil_derrick');
    expect(t.resourceNode).toBe('oil');
    expect(t.resourceAmount).toBe(99);
  });
});

describe('a city from before oil existed', () => {
  it('shows no Oil Derrick button; one with an oil stock does, even an empty one', () => {
    expect(isOilToolVisible({ oil: undefined })).toBe(false);
    expect(isOilToolVisible({ oil: 0 })).toBe(true);
    expect(isOilToolVisible({ oil: 40 })).toBe(true);
  });

  it('the toolbar button sits in the Direct Plop group beside the Coal Mine button, once', async () => {
    const fsMod = (await import('node:fs' as string)) as { readFileSync(filePath: string, encoding: string): string };
    const html = fsMod.readFileSync(`${REPO_ROOT}index.html`, 'utf8');
    const groupOf = (tool: string): string => {
      const at = html.indexOf(`data-tool="${tool}"`);
      expect(at).toBeGreaterThan(0);
      const start = html.lastIndexOf('<details', at);
      const end = html.indexOf('</details>', at);
      expect(html.slice(start, start + 40)).toContain('smart-subpalette');
      return html.slice(start, end);
    };
    expect(groupOf('civ_oil_derrick')).toBe(groupOf('civ_coal_mine'));
    expect(html.match(/data-tool="civ_oil_derrick"/g)).toHaveLength(1);
    expect(html.indexOf('data-tool="civ_oil_derrick"')).toBeGreaterThan(html.indexOf('data-tool="civ_coal_mine"'));
  });
});

describe('saving an Oil Derrick', () => {
  it('a derrick and its field survive a save and load', () => {
    const { w } = arena();
    derrickOnField(w, 40, 40, 150.5); // a fractional amount must survive too
    const loaded = WorldState.deserialize(w.serialize());
    const back = loaded.tiles[40][40];
    expect(back.structure).toBe('oil_derrick');
    expect(back.resourceNode).toBe('oil');
    expect(back.resourceAmount).toBeCloseTo(150.5, 9);
  });

  it('the snapshot path used by undo keeps the derrick and its field', () => {
    const { w } = arena();
    derrickOnField(w, 40, 40, 77);
    const copy = cachedWorldFromKey('oil-derrick:living_pantheon:2026:norivals', () => new WorldState('living_pantheon', SEED, false, { rivals: false }));
    copy.restoreFromSnapshot(JSON.parse(JSON.stringify(w.toSnapshot())));
    expect(copy.tiles[40][40].structure).toBe('oil_derrick');
    expect(copy.tiles[40][40].resourceNode).toBe('oil');
    expect(copy.tiles[40][40].resourceAmount).toBe(77);
  });
});
