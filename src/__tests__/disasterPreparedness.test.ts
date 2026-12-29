import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { STRUCTURE_DEFS, getFixedMultiTileDims } from '../sim/constants.ts';
import { isUpgradeableSocialFacility } from '../sim/serviceCapacity.ts';
import { canPlaceDecreeAtInWorld, type PlacementValidationHost } from '../sim/world/placementValidation.ts';
import {
  EMERGENCY_SHELTER_BEDS_PER_LEVEL,
  EVAC_OUTPUT_MULT,
  EVAC_UPKEEP_GOLD_PER_TICK,
  emergencyShelterBeds,
  evaluateCivEvacuation,
  evacuationDeathcareMultiplier,
  evacuationEconomyModifiers,
  findNearestEmergencyShelter,
  toggleCityEvacuation,
} from '../sim/evacuation.ts';
import { DISASTER_DEFS, startTelegraphedDisaster } from '../sim/telegraphedDisasters.ts';
import { pedestrianCadenceFactor } from '../render3d/dynamic/pedestrians.ts';
import { buildDisasterTrackGeometry } from '../render3d/disasterTrack3d.ts';
import { BUILDING_BUILDERS } from '../render3d/buildings/registry.ts';
import { Frame as FrameCls, type Batches, type Frame, type Lot } from '../render3d/buildings/kit.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import type { Tile } from '../types.ts';

function makeTestLot(
  st: 'early_warning_radar' | 'tsunami_buoy' | 'emergency_shelter',
  opts: { lit?: number; level?: number; damaged?: boolean } = {}
): { lot: Lot; batches: Batches } {
  const dims = getFixedMultiTileDims(st, 0) ?? { w: 1, h: 1 };
  const batches: Batches = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
  const f: Frame = new FrameCls(batches, 0, 0, 0, 0);
  const lot: Lot = {
    f,
    hu: dims.w * 0.5,
    hv: dims.h * 0.5,
    y0: 0,
    tx: 120,
    ty: 120,
    w: dims.w,
    h: dims.h,
    era: 2,
    level: (opts.level ?? 2) as Tile['level'],
    density: 3,
    style: 'concrete',
    theme: 'auto_era',
    district: null,
    lit: opts.lit ?? 1,
    abandoned: false,
    damaged: Boolean(opts.damaged),
    scorched: false,
    waterSides: [false, false, false, false],
    railSides: [false, false, false, false],
    waterWorld: [false, false, false, false],
    railWorld: [false, false, false, false],
    r: (salt: number) => {
      const s = Math.sin(salt * 12.9898 + 78.233) * 43758.5453;
      return s - Math.floor(s);
    },
    civCol: [0.2, 0.4, 0.8],
  } as unknown as Lot;
  return { lot, batches };
}

function makeTown(): WorldState {
  const w = new WorldState();
  const civ = w.getChosenCiv();
  civ.era = 2;
  civ.population = 1000;
  civ.gold = 5000;
  civ.wood = 5000;
  civ.stone = 5000;
  w.crisisSettings = { enabled: true, powerGrid: true, waterPressure: true, supplyChain: true, raids: true, aiWars: true, disasters: true };
  for (let y = 110; y <= 130; y++) {
    for (let x = 110; x <= 130; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.ownerCivId = civ.id;
      t.multiTileOrigin = undefined;
      t.powered = true;
      t.watered = true;
      t.roadConnected = true;
    }
  }
  // Give a coastal water edge for buoy placement
  for (let y = 126; y <= 130; y++) {
    for (let x = 110; x <= 130; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'water';
      t.elevation = 0;
    }
  }
  return w;
}

describe('Disaster Preparedness, Early Warning & Evacuation', () => {
  it('defines radar (1×1 hilltop), buoy (1×1 open water), and emergency shelter (2×2 Lv 1–4)', () => {
    expect(STRUCTURE_DEFS.early_warning_radar.minEra).toBe(2);
    expect(STRUCTURE_DEFS.tsunami_buoy.minEra).toBe(2);
    expect(STRUCTURE_DEFS.emergency_shelter.minEra).toBe(2);
    expect(getFixedMultiTileDims('emergency_shelter', 0)).toEqual({ w: 2, h: 2 });
    expect(isUpgradeableSocialFacility('emergency_shelter')).toBe(true);
    expect(emergencyShelterBeds({ structure: 'emergency_shelter', level: 1 })).toBe(EMERGENCY_SHELTER_BEDS_PER_LEVEL);
    expect(emergencyShelterBeds({ structure: 'emergency_shelter', level: 4 })).toBe(EMERGENCY_SHELTER_BEDS_PER_LEVEL * 4);
  });

  it('validates radar hilltop placement and buoy open-water placement', () => {
    const w = makeTown();
    const host = w as unknown as PlacementValidationHost;
    const hill = w.tiles[115][115];
    hill.elevation = 3;
    expect(canPlaceDecreeAtInWorld(host, hill, 'early_warning_radar')).toBe(true);

    const sea = w.tiles[128][118];
    expect(canPlaceDecreeAtInWorld(host, sea, 'tsunami_buoy')).toBe(true);
    const land = w.tiles[118][118];
    expect(canPlaceDecreeAtInWorld(host, land, 'tsunami_buoy')).toBe(false);
  });

  it('computes warning lead time bonuses, casualty cuts, and economy trade-offs', () => {
    const w = makeTown();
    const civ = w.getChosenCiv();
    const radar = w.tiles[115][115];
    radar.structure = 'early_warning_radar';
    radar.buildProgress = 100;
    radar.powered = true;
    const buoy = w.tiles[128][118];
    buoy.structure = 'tsunami_buoy';
    buoy.buildProgress = 100;
    buoy.powered = false; // self-powered solar
    const shelter = w.tiles[118][118];
    shelter.structure = 'emergency_shelter';
    shelter.level = 2; // 1000 beds = 100% coverage of 1000 pop
    shelter.multiTileOrigin = { x: 118, y: 118 };
    shelter.multiTileSize = { w: 2, h: 2 };
    shelter.buildProgress = 100;
    shelter.roadConnected = true;

    const owned = [radar, buoy, shelter];
    const idleRep = evaluateCivEvacuation(w, civ, owned);
    expect(idleRep.radarCount).toBe(1);
    expect(idleRep.buoyCount).toBe(1);
    expect(idleRep.warningBonusTicks).toBe(7); // +3 radar +4 buoy
    expect(evacuationDeathcareMultiplier(w, civ)).toBe(1);
    expect(evacuationEconomyModifiers(w, civ)).toEqual({ outputMult: 1, upkeepGoldPerTick: 0, healthDrainMult: 1 });

    const res = toggleCityEvacuation(w, civ.id, true);
    expect(res.ok).toBe(true);
    expect(res.active).toBe(true);
    expect(civ.evacuationReport?.shelteredCitizens).toBe(1000);
    expect(civ.evacuationReport?.casualtyReductionPct).toBe(85);
    expect(evacuationDeathcareMultiplier(w, civ)).toBeCloseTo(0.15, 2);
    expect(evacuationEconomyModifiers(w, civ).outputMult).toBe(EVAC_OUTPUT_MULT);
    expect(evacuationEconomyModifiers(w, civ).upkeepGoldPerTick).toBe(EVAC_UPKEEP_GOLD_PER_TICK);
    expect(findNearestEmergencyShelter(w.tiles, civ.id, 114, 114)).toEqual({ x: 119, y: 119 });

    // Stand down when disasters crisis toggle is turned off
    w.setCrisisSettings({ ...w.crisisSettings, disasters: false });
    expect(civ.evacuationActive).toBe(false);
    expect(evacuationDeathcareMultiplier(w, civ)).toBe(1);
    expect(toggleCityEvacuation(w, civ.id, true).ok).toBe(false);
  });

  it('self-powers finished offshore tsunami buoys in city utility pass without powering neighbors', () => {
    const w = makeTown();
    const civ = w.getChosenCiv();
    // Clear pre-seeded power/utilities around the buoy corridor so only citySystems sets them
    for (let y = 126; y <= 130; y++) {
      for (let x = 114; x <= 122; x++) {
        const t = w.tiles[y][x];
        t.powered = false;
        t.watered = false;
        t.roadConnected = false;
        t.missingUtility = 'none';
      }
    }
    const buoy = w.tiles[128][118];
    buoy.structure = 'tsunami_buoy';
    buoy.ownerCivId = civ.id;
    buoy.buildProgress = 100;
    const adjWater = w.tiles[128][119];

    w.stepWorldTick();

    expect(buoy.powered).toBe(true);
    expect(buoy.missingUtility).toBe('none');
    expect(adjWater.powered).toBe(false);
  });

  it('supports tornado and tsunami telegraphed disasters and gates them behind crisis settings', () => {
    const w = makeTown();
    expect(DISASTER_DEFS.tornado).toBeDefined();
    expect(DISASTER_DEFS.tsunami).toBeDefined();
    const shelter = w.tiles[118][118];
    shelter.structure = 'emergency_shelter';
    shelter.buildProgress = 100;
    const radar = w.tiles[115][115];
    radar.structure = 'early_warning_radar';
    radar.buildProgress = 100;

    w.setCrisisSettings({ ...w.crisisSettings, disasters: false });
    expect(startTelegraphedDisaster(w, 'tornado', { x: 120, y: 120 })).toBeNull();

    w.setCrisisSettings({ ...w.crisisSettings, disasters: true });
    expect(startTelegraphedDisaster(w, 'tornado', { x: 120, y: 120 })).not.toBeNull();
    expect(w.activeDisaster?.kind).toBe('tornado');
    expect(w.activeDisaster?.stage).toBe('warning');
    expect(w.activeDisaster!.ticksRemainingInStage).toBeGreaterThanOrEqual(6);

    // Save/load preserves evacuationActive cleanly
    w.getChosenCiv().evacuationActive = true;
    const raw = w.serialize();
    const loaded = WorldState.deserialize(raw);
    expect(loaded.getChosenCiv().evacuationActive).toBe(true);
  });

  it('sprints pedestrians during evacuation and builds valid track & building 3D geometry', () => {
    const calm = pedestrianCadenceFactor('Summer', 0, 0, 0, null, false);
    const evac = pedestrianCadenceFactor('Summer', 0, 0, 0, null, true);
    expect(evac.beachAllowed).toBe(false);
    expect(evac.waterParkAllowed).toBe(false);
    expect(evac.parkKeep).toBeLessThan(calm.parkKeep);
    expect(evac.speedMult).toBeGreaterThan(1.4);

    const flat = () => 0.1;
    const geom = buildDisasterTrackGeometry(
      {
        activeDisaster: {
          id: 'd1',
          kind: 'tornado',
          stage: 'warning',
          targetCivId: 0,
          center: { x: 120, y: 120 },
          ticksRemainingInStage: 5,
          warningTicksTotal: 6,
          impactTicksTotal: 5,
          recoveryTicksTotal: 6,
          chosenResponse: 'none',
          responseCostGold: 0,
          startedTick: 1,
        },
        evacuationActive: true,
        shelters: [{ x: 118, y: 118 }],
      },
      flat
    );
    expect(geom.alertCount).toBe(1);
    expect(geom.shelterCount).toBe(1);
    expect(geom.alertIndices.length).toBeGreaterThan(0);
    expect(geom.shelterIndices.length).toBeGreaterThan(0);

    for (const st of ['early_warning_radar', 'tsunami_buoy', 'emergency_shelter'] as const) {
      const lit = makeTestLot(st, { lit: 1, level: 3 });
      BUILDING_BUILDERS[st](lit.lot);
      const verts = lit.batches.s.pos.length + lit.batches.m.pos.length + lit.batches.g.pos.length + lit.batches.e.pos.length;
      expect(verts).toBeGreaterThan(0);
      expect(lit.batches.e.pos.length).toBeGreaterThan(0);
      for (const p of lit.batches.s.pos) expect(Number.isFinite(p)).toBe(true);

      // Dark-lot lit=0 emits zero emissive vertices across all 3 structures (engine invariant)
      const unp = makeTestLot(st, { lit: 0, level: 2 });
      BUILDING_BUILDERS[st](unp.lot);
      expect(unp.batches.e.pos.length).toBe(0);
      const dmg = makeTestLot(st, { lit: 1, damaged: true });
      BUILDING_BUILDERS[st](dmg.lot);
      expect(dmg.batches.e.pos.length).toBe(0);
    }
  });
});
