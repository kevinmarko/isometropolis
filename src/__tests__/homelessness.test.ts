import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { recalculateTerritories, stepCivilizationsTick } from '../sim/civAi.ts';
import { STRUCTURE_DEFS, TOOL_DEFS } from '../sim/constants.ts';
import { encampmentDesirabilityPenalty } from '../sim/homelessness.ts';
import { WorldState } from '../sim/engine.ts';
import {
  HOMELESSNESS_CRISIS_SHARE_PCT,
  HOMELESSNESS_MIN_POP,
  homelessnessHappinessPenalty,
  stepHomelessnessTick,
} from '../sim/homelessness.ts';
import { annexVassal, handleStructureDefeatedInCombat } from '../sim/warfare.ts';
import type { Tile } from '../types.ts';
import { build, countDegenerate, findCoplanarOverlaps, maxEmis, OX, OY, place, resetPatch, resetTile } from './helpers/render3dProbe.ts';

describe('Housing Affordability & Homelessness', () => {
  it('defines homeless_shelter structure & tool', () => {
    expect(STRUCTURE_DEFS.homeless_shelter.minEra).toBe(2);
    expect(TOOL_DEFS.civ_homeless_shelter.goldCost).toBeGreaterThan(0);
  });

  it('tracks rent burden, spawns encampments when unsheltered, and relieves them with inclusionaryZoning & shelters', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.population = HOMELESSNESS_MIN_POP + 220;
    civ.housingCap = 260;
    civ.taxRate = 15;

    const district = {
      id: 1,
      civId: civ.id,
      name: 'Downtown',
      color: '#60a5fa',
      specialization: 'general' as const,
      policies: {
        highRiseBan: false,
        ecoDistrict: false,
        freeTransitPass: false,
        taxRelief: false,
        inclusionaryZoning: false,
      },
    };
    w.districts.push(district);

    const owned: typeof w.tiles[0] = [];
    for (let x = 20; x < 28; x++) {
      const t = w.tiles[20][x];
      t.ownerCivId = civ.id;
      t.structure = 'house';
      t.buildProgress = 100;
      t.landValue = 88;
      t.districtId = district.id;
      owned.push(t);
    }
    for (let x = 20; x < 24; x++) {
      const p = w.tiles[21][x];
      p.ownerCivId = civ.id;
      p.structure = 'park';
      p.buildProgress = 100;
      owned.push(p);
    }

    for (let i = 0; i < 12; i++) {
      stepHomelessnessTick(w, civ, owned, true);
    }
    expect(civ.homelessCount ?? 0).toBeGreaterThan(15);
    expect(civ.homelessnessReport?.rentBurdenPct).toBeGreaterThanOrEqual(65);
    expect(civ.homelessnessReport?.encampmentCount).toBeGreaterThan(0);
    expect(homelessnessHappinessPenalty(civ)).toBeGreaterThan(0);
    expect(encampmentDesirabilityPenalty(w.tiles, 20, 21)).toBe(6);

    // Enable inclusionary zoning, lower tax, and add Homeless Shelter
    district.policies.inclusionaryZoning = true;
    civ.taxRate = 6;
    civ.housingCap = 500;
    const shelter = w.tiles[22][20];
    shelter.ownerCivId = civ.id;
    shelter.structure = 'homeless_shelter';
    shelter.buildProgress = 100;
    shelter.level = 2;
    shelter.roadConnected = true;
    shelter.watered = true;
    shelter.powered = true;
    owned.push(shelter);

    for (let i = 0; i < 20; i++) {
      stepHomelessnessTick(w, civ, owned, true);
    }
    expect(civ.homelessnessReport?.inclusionaryCoveredPct).toBe(100);
    expect(civ.homelessnessReport?.encampmentCount).toBe(0);
    expect(civ.homelessCount ?? 0).toBeLessThanOrEqual(5);
  });

  it('survives compact & snapshot save round-trip and old-save defaults', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.homelessCount = 42;
    w.tiles[20][20].ownerCivId = civ.id;
    w.tiles[20][20].structure = 'homeless_shelter';
    w.tiles[20][20].buildProgress = 100;
    w.tiles[20][21].ownerCivId = civ.id;
    w.tiles[20][21].structure = 'park';
    w.tiles[20][21].buildProgress = 100;
    w.tiles[20][21].hasEncampment = true;

    const compact = w.serialize();
    const loaded = WorldState.deserialize(compact);
    expect(loaded.tiles[20][20].structure).toBe('homeless_shelter');
    expect(loaded.tiles[20][21].hasEncampment).toBe(true);
    expect(loaded.getCiv(civ.id)?.homelessCount).toBe(42);

    const legacyRaw = JSON.parse(compact);
    delete legacyRaw.civs[0].homelessCount;
    const legacyLoaded = WorldState.deserialize(JSON.stringify(legacyRaw));
    expect(legacyLoaded.getCiv(civ.id)?.homelessCount).toBe(0);
  });

  it('builds overlap-free 3D geometry for homeless_shelter and park encampment tents', () => {
    const w = new WorldState();
    for (const row of w.tiles) for (const t of row) resetTile(t);
    w.districts = [];
    const mesh = new TerrainMeshCache();

    resetPatch(w);
    place(w, OX, OY, 'homeless_shelter', 3, true, 1);
    const campPark = place(w, OX + 2, OY, 'park', 3, true, 1);
    campPark.hasEncampment = true;
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion + 1);
    const batches = build(w, mesh);
    const list = [batches.solid, batches.emissive, batches.glass, batches.metal];
    expect(batches.solid.pos.length).toBeGreaterThan(0);
    for (const bat of list) expect(countDegenerate(bat)).toBe(0);
    expect(findCoplanarOverlaps(list)).toEqual([]);
    expect(maxEmis(batches)).toBeGreaterThan(0);

    resetPatch(w);
    place(w, OX, OY, 'homeless_shelter', 3, false, 1);
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion + 2);
    const dark = build(w, mesh);
    expect(maxEmis(dark)).toBe(0);
  });

  it('clears hasEncampment on cell overwrite and skips burning/flooded parks for new camps', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.population = HOMELESSNESS_MIN_POP + 200;
    civ.homelessCount = 45;

    const vac = w.tiles[25][25];
    vac.ownerCivId = civ.id;
    vac.structure = 'none';
    vac.zone = 'residential';
    vac.hasEncampment = true;
    w.clearCellForStamp(25, 25);
    expect(vac.hasEncampment).toBeUndefined();

    const burningPark = w.tiles[26][25];
    burningPark.ownerCivId = civ.id;
    burningPark.structure = 'park';
    burningPark.buildProgress = 100;
    burningPark.onFire = 2;

    const floodedPark = w.tiles[26][26];
    floodedPark.ownerCivId = civ.id;
    floodedPark.structure = 'park';
    floodedPark.buildProgress = 100;
    floodedPark.floodTimer = 2;

    const cleanPark = w.tiles[26][27];
    cleanPark.ownerCivId = civ.id;
    cleanPark.structure = 'park';
    cleanPark.buildProgress = 100;

    stepHomelessnessTick(w, civ, [burningPark, floodedPark, cleanPark], true);
    expect(burningPark.hasEncampment).toBeUndefined();
    expect(floodedPark.hasEncampment).toBeUndefined();
    expect(cleanPark.hasEncampment).toBe(true);
  });
});

/** Clear a strip of ground for `civId`; returns a tile getter. */
function strip(w: WorldState, civId: number): (x: number, y?: number) => Tile {
  for (let y = 56; y <= 64; y++) {
    for (let x = 50; x <= 85; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civId;
      t.structure = 'none';
      t.zone = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
  return (x, y = 60) => w.tiles[y][x];
}

function parkCamp(t: Tile): Tile {
  t.structure = 'park';
  t.buildProgress = 100;
  t.hasEncampment = true;
  return t;
}

function lotCamp(t: Tile): Tile {
  t.structure = 'none';
  t.zone = 'residential';
  t.hasEncampment = true;
  return t;
}

function townHall(t: Tile): void {
  t.structure = 'town_hall';
  t.buildProgress = 100;
  t.hp = 1;
  t.maxHp = 400;
}

describe('tents do not stay on land that changes hands', () => {
  function war() {
    const w = new WorldState();
    const attacker = w.getChosenCiv();
    const defender = w.civs.find((c) => c.id !== attacker.id && c.isAlive)!;
    const at = strip(w, defender.id);
    townHall(at(60));
    return { w, attacker, defender, at };
  }

  it('tents vanish from annexed land', () => {
    const { w, attacker, defender, at } = war();
    attacker.doctrine = 'balanced'; // the defender keeps its other hall, so only the neighbourhood is annexed
    const park = parkCamp(at(63));
    const lot = lotCamp(at(57));
    const outside = parkCamp(at(78));

    handleStructureDefeatedInCombat(w, 60, 60, attacker.id);

    expect(park.ownerCivId).toBe(attacker.id);
    expect(lot.ownerCivId).toBe(attacker.id);
    expect(park.hasEncampment).toBeUndefined();
    expect(lot.hasEncampment).toBeUndefined();
    expect(outside.ownerCivId).toBe(defender.id);
    expect(outside.hasEncampment).toBe(true);
  });

  it('tents vanish from a fallen realm after its last hall is taken', () => {
    const { w, attacker, defender, at } = war();
    attacker.doctrine = 'conquest';
    for (const row of w.tiles) {
      for (const t of row) {
        if (t.ownerCivId === defender.id && t.structure === 'town_hall' && (t.x !== 60 || t.y !== 60)) t.structure = 'none';
      }
    }
    const far = parkCamp(at(80));

    handleStructureDefeatedInCombat(w, 60, 60, attacker.id);

    expect(defender.isAlive).toBe(false);
    expect(far.ownerCivId).not.toBe(defender.id);
    expect(far.hasEncampment).toBeUndefined();
  });

  it('tents vanish from an annexed vassal', () => {
    const { w, attacker, defender, at } = war();
    defender.vassalOf = attacker.id;
    const park = parkCamp(at(63));

    expect(annexVassal(w, attacker.id, defender.id).ok).toBe(true);

    expect(park.ownerCivId).toBe(attacker.id);
    expect(park.hasEncampment).toBeUndefined();
  });

  it('tents vanish from land left unowned', () => {
    const { w, defender, at } = war();
    defender.isAlive = false;
    const park = parkCamp(at(63));
    const lot = lotCamp(at(57));
    // Already unowned (a camp left behind in an older save).
    const stray = lotCamp(at(70));
    stray.zone = 'none';
    stray.ownerCivId = null;

    recalculateTerritories(w);

    expect([park.ownerCivId, lot.ownerCivId]).toEqual([null, null]);
    expect([park.hasEncampment, lot.hasEncampment, stray.hasEncampment]).toEqual([undefined, undefined, undefined]);
  });

  it('tents vanish when a realm with no hall gives up its land', () => {
    const { w, defender, at } = war();
    at(60).structure = 'none';
    for (const row of w.tiles) {
      for (const t of row) {
        if (t.ownerCivId === defender.id && t.structure === 'town_hall') t.structure = 'none';
      }
    }
    const park = parkCamp(at(63));
    // Big and crowded enough that its own homelessness pass keeps the camp up to the moment it falls.
    defender.population = 400;
    defender.housingCap = 100;
    defender.homelessCount = 300;

    stepCivilizationsTick(w);

    expect(park.ownerCivId).not.toBe(defender.id);
    expect(park.hasEncampment).toBeUndefined();
  });
});

describe('Homelessness is judged by share of the population', () => {
  function cityWith(population: number, unhoused: number) {
    const w = new WorldState();
    w.districts = [];
    const civ = w.getChosenCiv();
    civ.population = population;
    civ.housingCap = Math.round(population * 1.1); // homes are not short, so rent stays affordable
    civ.taxRate = 8;
    civ.taxPolicy = undefined;
    civ.homelessCount = unhoused;
    const home = w.tiles[20][20];
    Object.assign(home, { ownerCivId: civ.id, structure: 'house', buildProgress: 100, landValue: 40, districtId: null });
    stepHomelessnessTick(w, civ, [home], false);
    return civ;
  }

  it('10,000 people with 60 unsheltered is tight, not crisis', () => {
    expect(cityWith(10_000, 60).homelessnessReport?.status).toBe('tight');
  });

  it('turns to crisis at 4% of the population, in a small city and a large one', () => {
    expect(HOMELESSNESS_CRISIS_SHARE_PCT).toBe(4);
    for (const population of [500, 20_000]) {
      expect(cityWith(population, population * 0.04).homelessnessReport?.status).toBe('crisis');
      expect(cityWith(population, population * 0.03).homelessnessReport?.status).toBe('tight');
    }
  });

  it('penalty is equal for equal shares in small and large cities', () => {
    for (const share of [0.02, 0.05, 0.1]) {
      const small = homelessnessHappinessPenalty(cityWith(400, 400 * share));
      const large = homelessnessHappinessPenalty(cityWith(20_000, 20_000 * share));
      expect(small).toBeGreaterThan(0);
      expect(small).toBe(large);
    }
  });

  it('penalty grows with the share and stops at the cap', () => {
    const at = (share: number) => homelessnessHappinessPenalty(cityWith(5_000, 5_000 * share));
    expect(at(0.02)).toBeLessThan(at(0.04));
    expect(at(0.04)).toBeLessThan(at(0.08));
    expect(at(0.12)).toBe(15);
    expect(at(0.5)).toBe(15);
  });

  it('one or two people without a home cost nothing', () => {
    expect(homelessnessHappinessPenalty(cityWith(HOMELESSNESS_MIN_POP, 2))).toBe(0);
    expect(homelessnessHappinessPenalty(cityWith(10_000, 10))).toBe(0);
  });
});
