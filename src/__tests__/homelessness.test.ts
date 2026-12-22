import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { STRUCTURE_DEFS, TOOL_DEFS } from '../sim/constants.ts';
import { encampmentDesirabilityPenalty } from '../sim/homelessness.ts';
import { WorldState } from '../sim/engine.ts';
import {
  HOMELESSNESS_MIN_POP,
  homelessnessHappinessPenalty,
  stepHomelessnessTick,
} from '../sim/homelessness.ts';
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
