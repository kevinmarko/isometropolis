/**
 * Rival AI autonomous adoption of the 6 building packs (22 structures) via `src/sim/aiPackBuilds.ts`.
 */
import { describe, expect, it } from 'vitest';
import {
  AI_PACK_CFG,
  AI_PACK_KINDS,
  aiPackReserveGold,
  aiPackTurn,
  stepAiPackBuild,
  type AiPackKind,
} from '../sim/aiPackBuilds.ts';
import { placeAiStructure } from '../sim/civAi.ts';
import { STRUCTURE_DEFS, getAiDefaultMultiTileDims, isMultiTilePrimary } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { touchesIntakeWater } from '../sim/utilities/common.ts';
import { MAP_SIZE, type StructureType, type Tile } from '../types.ts';

function resetTile(t: Tile, elevation = 1, terrain: Tile['terrain'] = 'grass'): void {
  t.elevation = elevation as Tile['elevation'];
  t.terrain = terrain;
  t.moisture = 45;
  t.fertility = 70;
  t.ownerCivId = null;
  t.zone = 'none';
  t.zoneDensity = 1;
  t.structure = 'none';
  t.structureEra = 1;
  t.level = 1;
  t.hp = 0;
  t.maxHp = 0;
  t.buildProgress = 100;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
  t.elevatedDeck = undefined;
  t.historic = false;
  t.hasWaterfall = false;
  t.resourceNode = 'none';
  t.resourceAmount = 0;
  t.pollution = 0;
}

function collectCivStructTiles(world: WorldState, civId: number): Tile[] {
  const out: Tile[] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = world.tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      if (t.ownerCivId === civId && t.structure !== 'none') out.push(t);
    }
  }
  return out;
}

function makeRivalTestWorld(opts: { withHills?: boolean; withCoast?: boolean; era?: 1 | 2 | 3; pop?: number } = {}) {
  const world = new WorldState('living_pantheon', 7331);
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      resetTile(world.tiles[y][x], 1, 'grass');
    }
  }
  world.units = [];
  world.transitLines = [];
  world.aerialLines = [];
  world.districts = [];
  world.weather = [];

  const chosen = world.getChosenCiv();
  chosen.isAlive = true;
  chosen.autoBuild = false;
  chosen.capital = { x: 20, y: 20 };
  chosen.cities = [{ x: 20, y: 20 }];
  world.tiles[20][20].ownerCivId = chosen.id;
  world.tiles[20][20].structure = 'town_hall';

  const rival = world.civs.find((c) => c.id !== chosen.id)!;
  for (const c of world.civs) {
    if (c.id !== chosen.id && c.id !== rival.id) c.isAlive = false;
  }
  rival.isAlive = true;
  rival.autoBuild = true;
  rival.era = opts.era ?? 3;
  rival.population = opts.pop ?? 220;
  rival.residents = rival.population;
  rival.gold = 25000;
  rival.wood = 5000;
  rival.stone = 5000;
  rival.food = 2000;
  rival.capital = { x: 80, y: 80 };
  rival.cities = [{ x: 80, y: 80 }];

  // Claim a generous territory around (80, 80)
  for (let y = 62; y <= 98; y++) {
    for (let x = 62; x <= 98; x++) {
      world.tiles[y][x].ownerCivId = rival.id;
    }
  }

  // Optional elevation-2 upland plateau to the north of the capital
  if (opts.withHills !== false) {
    for (let y = 65; y <= 75; y++) {
      for (let x = 68; x <= 92; x++) {
        world.tiles[y][x].elevation = 2;
      }
    }
  }

  // Optional coastline + fish shoals to the south of the capital
  if (opts.withCoast !== false) {
    for (let y = 89; y <= 96; y++) {
      for (let x = 66; x <= 94; x++) {
        world.tiles[y][x].elevation = 0;
        world.tiles[y][x].terrain = 'water';
      }
    }
    world.tiles[91][80].resourceNode = 'fish';
    world.tiles[91][80].resourceAmount = 10;
  }

  // Capital hub: town_hall, road spine, homes, market, police_station, power_plant
  const put = (x: number, y: number, st: StructureType) => {
    const t = world.tiles[y][x];
    t.ownerCivId = rival.id;
    t.structure = st;
    t.structureEra = rival.era;
    t.buildProgress = 100;
    t.powered = true;
    t.watered = true;
    t.roadConnected = true;
    t.maxHp = STRUCTURE_DEFS[st].maxHp;
    t.hp = t.maxHp;
  };
  put(80, 80, 'town_hall');
  for (let x = 72; x <= 88; x++) put(x, 81, 'road');
  for (let x = 74; x <= 78; x++) put(x, 82, 'apartment');
  put(82, 80, 'market');
  put(83, 80, 'police_station');
  put(84, 80, 'power_plant');
  put(85, 80, 'aqueduct');

  // Align tick to rival's pack turn
  world.totalTicks = 0;
  while (!aiPackTurn(world, rival)) world.totalTicks++;

  return { world, chosen, rival };
}

function finishAllRivalBuilds(world: WorldState, civId: number): void {
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      if (t.ownerCivId === civId && t.structure !== 'none') t.buildProgress = 100;
    }
  }
}

describe('Rival AI building packs (src/sim/aiPackBuilds.ts)', () => {
  it('never builds for the chosen player civ, dead civs, autoBuild=false civs, or below reserve', () => {
    const { world, chosen, rival } = makeRivalTestWorld();

    // Chosen civ: always null even on its matching turn
    world.totalTicks = 0;
    while (!aiPackTurn(world, chosen)) world.totalTicks++;
    expect(
      stepAiPackBuild(world, chosen, collectCivStructTiles(world, chosen.id), {
        powerReady: true,
        placeStructure: placeAiStructure,
      })
    ).toBeNull();

    // Rival with autoBuild=false
    world.totalTicks = 0;
    while (!aiPackTurn(world, rival)) world.totalTicks++;
    rival.autoBuild = false;
    expect(
      stepAiPackBuild(world, rival, collectCivStructTiles(world, rival.id), {
        powerReady: true,
        placeStructure: placeAiStructure,
      })
    ).toBeNull();
    rival.autoBuild = true;

    // Rival below reserve (including charter savingFor)
    rival.gold = 100;
    expect(
      stepAiPackBuild(world, rival, collectCivStructTiles(world, rival.id), {
        powerReady: true,
        savingFor: 200,
        placeStructure: placeAiStructure,
      })
    ).toBeNull();
    expect(rival.gold).toBe(100);

    // Dead rival
    rival.gold = 25000;
    rival.isAlive = false;
    expect(
      stepAiPackBuild(world, rival, collectCivStructTiles(world, rival.id), {
        powerReady: true,
        placeStructure: placeAiStructure,
      })
    ).toBeNull();
  });

  it('builds all 22 pack structures across turns with valid multi-tile footprints and zero ctx.rng draws', () => {
    const { world, rival } = makeRivalTestWorld({ withHills: true, withCoast: true, era: 3, pop: 240 });
    world.seaLevelCm = 14;

    let rngCalls = 0;
    const origRng = world.rng.bind(world);
    world.rng = () => {
      rngCalls++;
      return origRng();
    };

    const builtKinds = new Set<AiPackKind>();
    for (let turn = 0; turn < 60; turn++) {
      world.totalTicks += AI_PACK_CFG.everyTicks;
      finishAllRivalBuilds(world, rival.id);
      const res = stepAiPackBuild(world, rival, collectCivStructTiles(world, rival.id), {
        powerReady: true,
        powerTight: true,
        waterShort: true,
        foodTight: true,
        placeStructure: placeAiStructure,
      });
      if (!res) continue;
      builtKinds.add(res.kind);

      // Verify footprint geometry, flat elevation, and owner
      const dims = getAiDefaultMultiTileDims(res.kind) ?? { w: 1, h: 1 };
      expect(res.w).toBe(dims.w);
      expect(res.h).toBe(dims.h);
      const baseElev = world.tiles[res.y][res.x].elevation;
      for (let dy = 0; dy < res.h; dy++) {
        for (let dx = 0; dx < res.w; dx++) {
          const cell = world.tiles[res.y + dy][res.x + dx];
          expect(cell.structure).toBe(res.kind);
          expect(cell.ownerCivId).toBe(rival.id);
          expect(cell.elevation).toBe(baseElev);
          if (dims.w * dims.h > 1) {
            expect(cell.multiTileOrigin).toEqual({ x: res.x, y: res.y });
            expect(cell.multiTileSize).toEqual(dims);
          }
        }
      }

      // Alpine & coastal geography invariants
      if (res.kind === 'ski_resort' || res.kind === 'hilltop_observatory') {
        expect(baseElev).toBe(2);
      }
      if (res.kind === 'fishery_cannery' || res.kind === 'desalination_plant') {
        expect(touchesIntakeWater(world.tiles, res.x, res.y, res.w, res.h)).toBe(true);
      }
    }

    expect(rngCalls).toBe(0);
    for (const kind of AI_PACK_KINDS) {
      expect(builtKinds.has(kind), `expected rival AI to build ${kind}`).toBe(true);
    }
  });

  it('respects geography limits (no alpine resorts on flat maps, no coastal packs inland) and protects deposits/ruins', () => {
    const { world, rival } = makeRivalTestWorld({ withHills: false, withCoast: false, era: 3, pop: 240 });

    // Seed protected deposits, ruins, historic tile, and zoned tiles around the capital
    world.tiles[78][80].resourceNode = 'coal';
    world.tiles[78][80].resourceAmount = 100;
    world.tiles[78][82].resourceNode = 'oil';
    world.tiles[78][82].resourceAmount = 100;
    world.tiles[78][84].structure = 'ruins';
    world.tiles[78][86].historic = true;
    world.tiles[79][78].zone = 'residential';

    const builtKinds = new Set<AiPackKind>();
    for (let turn = 0; turn < 40; turn++) {
      world.totalTicks += AI_PACK_CFG.everyTicks;
      finishAllRivalBuilds(world, rival.id);
      const res = stepAiPackBuild(world, rival, collectCivStructTiles(world, rival.id), {
        powerReady: true,
        powerTight: true,
        waterShort: true,
        foodTight: true,
        placeStructure: placeAiStructure,
      });
      if (res) builtKinds.add(res.kind);
    }

    // No elevation-2 hills -> no ski_resort or hilltop_observatory
    expect(builtKinds.has('ski_resort')).toBe(false);
    expect(builtKinds.has('hilltop_observatory')).toBe(false);
    // No coastline -> no fishery_cannery, desalination_plant, or tidal_surge_barrier
    expect(builtKinds.has('fishery_cannery')).toBe(false);
    expect(builtKinds.has('desalination_plant')).toBe(false);
    expect(builtKinds.has('tidal_surge_barrier')).toBe(false);

    // Protected tiles untouched
    expect(world.tiles[78][80].structure).toBe('none');
    expect(world.tiles[78][80].resourceNode).toBe('coal');
    expect(world.tiles[78][82].structure).toBe('none');
    expect(world.tiles[78][82].resourceNode).toBe('oil');
    expect(world.tiles[78][84].structure).toBe('ruins');
    expect(world.tiles[78][86].structure).toBe('none');
    expect(world.tiles[79][78].structure).toBe('none');
  });

  it('restricts war-time pack builds to emergency & coastal defense structures and honors gold reserve', () => {
    const { world, chosen, rival } = makeRivalTestWorld({ withHills: true, withCoast: true, era: 3, pop: 220 });
    world.seaLevelCm = 14;
    rival.relations[chosen.id] = 'war';
    chosen.relations[rival.id] = 'war';

    const allowedDuringWar = new Set<AiPackKind>([
      'neighborhood_clinic',
      'emergency_ops_center',
      'police_hq',
      'fire_aviation_base',
      'tidal_surge_barrier',
    ]);
    const builtKinds = new Set<AiPackKind>();
    for (let turn = 0; turn < 20; turn++) {
      world.totalTicks += AI_PACK_CFG.everyTicks;
      finishAllRivalBuilds(world, rival.id);
      const goldBefore = rival.gold;
      const res = stepAiPackBuild(world, rival, collectCivStructTiles(world, rival.id), {
        powerReady: true,
        placeStructure: placeAiStructure,
      });
      if (res) {
        builtKinds.add(res.kind);
        expect(allowedDuringWar.has(res.kind)).toBe(true);
        expect(rival.gold).toBeGreaterThanOrEqual(aiPackReserveGold(rival, res.kind, 0));
        expect(rival.gold).toBe(goldBefore - STRUCTURE_DEFS[res.kind].goldCost);
      }
    }
    expect(builtKinds.size).toBeGreaterThanOrEqual(3);
  });

  it('is deterministic across identical worlds and fires organically during stepWorldTick', () => {
    const a = makeRivalTestWorld({ withHills: true, withCoast: true, era: 2, pop: 90 });
    const b = makeRivalTestWorld({ withHills: true, withCoast: true, era: 2, pop: 90 });

    const seqA: string[] = [];
    const seqB: string[] = [];
    for (let turn = 0; turn < 12; turn++) {
      a.world.totalTicks += AI_PACK_CFG.everyTicks;
      b.world.totalTicks += AI_PACK_CFG.everyTicks;
      finishAllRivalBuilds(a.world, a.rival.id);
      finishAllRivalBuilds(b.world, b.rival.id);
      const ra = stepAiPackBuild(a.world, a.rival, collectCivStructTiles(a.world, a.rival.id), {
        powerReady: true,
        placeStructure: placeAiStructure,
      });
      const rb = stepAiPackBuild(b.world, b.rival, collectCivStructTiles(b.world, b.rival.id), {
        powerReady: true,
        placeStructure: placeAiStructure,
      });
      if (ra) seqA.push(`${ra.kind}@${ra.x},${ra.y}`);
      if (rb) seqB.push(`${rb.kind}@${rb.x},${rb.y}`);
    }
    expect(seqA.length).toBeGreaterThanOrEqual(6);
    expect(seqA).toEqual(seqB);

    // Live macro-tick integration: stepping the real simulation causes the rival to place pack buildings
    const live = makeRivalTestWorld({ withHills: true, withCoast: true, era: 3, pop: 180 });
    for (let i = 0; i < 36; i++) {
      live.world.stepWorldTick();
    }
    const packCount = collectCivStructTiles(live.world, live.rival.id).filter(
      (t) => isMultiTilePrimary(t) && (AI_PACK_KINDS as readonly string[]).includes(t.structure)
    ).length;
    expect(packCount).toBeGreaterThanOrEqual(1);
  });
});
