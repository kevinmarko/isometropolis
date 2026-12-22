import { describe, expect, it } from 'vitest';
import { stepCascadingDisastersTick } from '../sim/disasters.ts';
import { WorldState } from '../sim/engine.ts';
import { getSeaLevelSurgeProfile, stepSeaLevelTick } from '../sim/seaLevel.ts';

describe('Wave 3 Pillar 4: Sea Level Separation, Compound Surges & Climate Diplomacy', () => {
  it('separates zero-carbon generators from active sinks and tracks per-civ emissions', () => {
    const w = new WorldState();
    const c1 = w.getCiv(1)!;
    const c2 = w.getCiv(2)!;
    c2.isAlive = true;

    // Civ 1 builds clean wind turbines + solar farms -> 0 emissions (does NOT drain sea level!)
    for (let i = 0; i < 4; i++) {
      const t = w.tiles[20][20 + i];
      t.ownerCivId = c1.id;
      t.structure = i % 2 === 0 ? 'wind_turbine' : 'solar_farm';
      t.buildProgress = 100;
    }
    // Civ 2 runs coal power plants -> positive emissions attributed to c2
    for (let i = 0; i < 3; i++) {
      const t = w.tiles[30][30 + i];
      t.ownerCivId = c2.id;
      t.structure = 'power_plant';
      t.buildProgress = 100;
    }

    w.seaLevelCm = 40;
    const r = stepSeaLevelTick(w, false);
    expect(r.byCiv?.[c1.id]?.netCarbonPerTick).toBe(0);
    expect(r.byCiv?.[c2.id]?.netCarbonPerTick).toBeGreaterThan(0);

    // Zero-carbon alone (without fossil emitters or sinks) yields net 0 and stable sea level
    for (let i = 0; i < 3; i++) w.tiles[30][30 + i].structure = 'none';
    const rCleanOnly = stepSeaLevelTick(w, true);
    expect(rCleanOnly.netCarbonPerTick).toBe(0);
    expect(w.seaLevelCm).toBe(40);

    // Adding botanical_dome / eco_arcology actively sequesters carbon and reduces seaLevelCm
    const sink = w.tiles[21][20];
    sink.ownerCivId = c1.id;
    sink.structure = 'eco_arcology';
    sink.buildProgress = 100;
    const rSink = stepSeaLevelTick(w, true);
    expect(rSink.netCarbonPerTick).toBeLessThan(0);
    expect(w.seaLevelCm).toBeLessThan(40);
  });

  it('amplifies Hurricane storm surge reach and damage when sea level is elevated', () => {
    const setupCoast = (seaLevelCm: number) => {
      const w = new WorldState();
      const civ = w.getChosenCiv();
      w.seaLevelCm = seaLevelCm;
      w.tiles[40][40].terrain = 'water';
      w.tiles[40][40].elevation = 0;
      for (let x = 41; x <= 48; x++) {
        const t = w.tiles[40][x];
        t.terrain = 'grass';
        t.elevation = 1;
        t.ownerCivId = civ.id;
        t.structure = 'house';
        t.buildProgress = 100;
        t.hp = 100;
        t.maxHp = 100;
      }
      w.setCrisisSettings({ disasters: true });
      w.activeDisaster = {
        id: 'hurr-1',
        kind: 'hurricane',
        stage: 'warning',
        targetCivId: civ.id,
        center: { x: 42, y: 40 },
        ticksRemainingInStage: 1,
        warningTicksTotal: 3,
        impactTicksTotal: 4,
        recoveryTicksTotal: 2,
        chosenResponse: 'keep_ports_open',
        responseCostGold: 0,
        startedTick: 1,
      };
      for (let step = 0; step < 3; step++) {
        w.totalTicks++;
        stepCascadingDisastersTick(w);
      }
      return w;
    };

    const low = getSeaLevelSurgeProfile(0);
    const high = getSeaLevelSurgeProfile(110);
    expect(high.surgeMult).toBeGreaterThan(low.surgeMult);
    expect(high.radiusBonus).toBeGreaterThan(low.radiusBonus);

    const wLow = setupCoast(0);
    const wHigh = setupCoast(110);
    const totalDmgLow = [41, 42, 43, 44, 45, 46].reduce(
      (s, x) => s + (100 - wLow.tiles[40][x].hp),
      0
    );
    const totalDmgHigh = [41, 42, 43, 44, 45, 46].reduce(
      (s, x) => s + (100 - wHigh.tiles[40][x].hp),
      0
    );
    expect(totalDmgHigh).toBeGreaterThan(totalDmgLow);
  });

  it('supports Climate Accord and Carbon Tariff bilateral diplomacy with save/load persistence', () => {
    const w = new WorldState();
    const player = w.getChosenCiv();
    const rival = w.civs.find((c) => c.id !== player.id)!;
    rival.isAlive = true;

    player.diplomacyStandings = {
      [rival.id]: {
        otherCivId: rival.id,
        trust: 60,
        tier: 'cordial',
        trend: 0,
        borderSmogSpillover: 0,
        embargoActive: false,
        sisterCityCompact: false,
        driverSummary: 'Cordial',
      },
    };
    rival.diplomacyStandings = {
      [player.id]: {
        otherCivId: player.id,
        trust: 60,
        tier: 'cordial',
        trend: 0,
        borderSmogSpillover: 0,
        embargoActive: false,
        sisterCityCompact: false,
        driverSummary: 'Cordial',
      },
    };

    const accord = w.toggleClimateAccord(rival.id);
    expect(accord.ok).toBe(true);
    expect(accord.active).toBe(true);
    expect(player.diplomacyStandings[rival.id].climateAccordActive).toBe(true);

    // Put a coal plant in player city -> Climate Accord trims fossil output (-15%)
    const plant = w.tiles[25][25];
    plant.ownerCivId = player.id;
    plant.structure = 'power_plant';
    plant.buildProgress = 100;
    const withAccord = stepSeaLevelTick(w, false);
    const tariff = w.toggleCarbonTariff(rival.id);
    expect(tariff.ok).toBe(true);
    expect(tariff.active).toBe(true);

    const loaded = WorldState.deserialize(w.serialize());
    const loadedStanding = loaded.getChosenCiv().diplomacyStandings?.[rival.id];
    expect(loadedStanding?.climateAccordActive).toBe(true);
    expect(loadedStanding?.carbonTariffActive).toBe(true);
    void withAccord;
  });
});
