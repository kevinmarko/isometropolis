import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { AMBIENT_NON_WILDLIFE_CAP, countNonWildlifeUnits, HERD_UNIT_LIMIT, stepHerds, WILDLIFE_CEILING } from '../sim/hunting.ts';
import { chooseAiBuild, createEmptyCounts } from '../sim/civAi.ts';
import { getLatestCitySystemsReport } from '../sim/citySystems.ts';
import { initScenarioOnWorld, isNoFossilAutoBuildActive } from '../sim/scenarios.ts';
import { pickAiPowerSource } from '../sim/utilities/power.ts';
import { aiWasteBuildWanted } from '../sim/utilities/waste.ts';
import type { StructureType } from '../types.ts';

describe('Decoupled late-game wildlife cap & clean-tech Auto-Build', () => {
  it('separates wildlife ceiling from ambient vehicles so Hunting Lodges still keep herds at 250+ city units', () => {
    const w = new WorldState('living_pantheon', 3101);
    const civ = w.getChosenCiv();
    const cap = civ.capital!;

    // Place a finished hunting lodge surrounded by clean woodland habitat
    const lx = cap.x + 15;
    const ly = cap.y + 15;
    for (let dy = -10; dy <= 10; dy++) {
      for (let dx = -10; dx <= 10; dx++) {
        const t = w.tiles[ly + dy]?.[lx + dx];
        if (!t) continue;
        t.terrain = 'forest';
        t.elevation = 1;
        t.structure = 'none';
      }
    }
    const lodge = w.tiles[ly][lx];
    lodge.ownerCivId = civ.id;
    lodge.structure = 'hunting_lodge';
    lodge.buildProgress = 100;

    // Pack the city with 265 non-wildlife commuters/trucks (past the old 240/260 shared unit ceiling)
    for (let i = 0; i < AMBIENT_NON_WILDLIFE_CAP + 5; i++) {
      w.spawnUnit({
        role: 'freight_truck',
        civId: civ.id,
        x: cap.x + 0.5,
        y: cap.y + 0.5,
        tx: cap.x + 2.5,
        ty: cap.y + 2.5,
        state: 'move',
        homeX: cap.x,
        homeY: cap.y,
        carryType: 'none',
        carryAmount: 0,
        hp: 40,
        maxHp: 40,
        attack: 0,
        cooldown: 0,
        era: civ.era,
        animPhase: 0,
        stateTimer: 5,
      });
    }
    expect(countNonWildlifeUnits(w)).toBeGreaterThanOrEqual(AMBIENT_NON_WILDLIFE_CAP);

    for (let t = 0; t < 32; t++) {
      w.totalTicks++;
      stepHerds(w, civ, [lodge]);
    }
    const deerCount = w.units.filter((u) => u.hp > 0 && u.role === 'wildlife').length;
    expect(deerCount).toBeGreaterThan(0);
    expect(WILDLIFE_CEILING).toBe(160);
    expect(HERD_UNIT_LIMIT).toBeGreaterThanOrEqual(500);
  });

  it('prevents Auto-Build from placing coal or fossil power plants in clean-tech no-fossil scenarios', () => {
    const w = new WorldState('living_pantheon', 3102);
    w.activeScenario = initScenarioOnWorld(w, 'delta_renewable_megaport');
    const chosen = w.getChosenCiv();
    chosen.autoBuild = true;
    chosen.era = 2;
    chosen.gold = 5000;
    chosen.wood = 5000;
    chosen.stone = 5000;

    expect(isNoFossilAutoBuildActive(w, chosen, w.chosenCivId)).toBe(true);

    // Direct pickAiPowerSource verification under noFossil=true
    const pickedSources: StructureType[] = [];
    pickAiPowerSource(
      (st, cond) => {
        if (typeof cond === 'function' ? cond() : cond) pickedSources.push(st);
      },
      chosen,
      chosen.era,
      0,
      undefined,
      {},
      {},
      true,
      true
    );
    expect(pickedSources).toContain('wind_turbine');
    expect(pickedSources).not.toContain('gas_plant');
    expect(pickedSources).not.toContain('power_plant');
    expect(pickedSources).not.toContain('plasma_gasifier');

    // Also run chooseAiBuild across 60 rolls with a power shortfall
    const stat = createEmptyCounts();
    chosen.population = 350;
    const sys = { ...getLatestCitySystemsReport(w, chosen.id)!, powerDemand: 220, powerCapacity: 20 };
    if (sys) {
      for (let i = 0; i < 60; i++) {
        w.totalTicks++;
        const picked = chooseAiBuild(w, chosen, stat, sys, 300, { computer: false, tick: w.totalTicks });
        expect(picked).not.toBe('power_plant');
        expect(picked).not.toBe('gas_plant');
        expect(picked).not.toBe('nuclear_plant');
        expect(picked).not.toBe('plasma_gasifier');
      }
    }

    // Also verify canal_venice_zero_car blocks fossil auto-build for chosen civ
    const w2 = new WorldState('archipelago_realms', 3103);
    w2.activeScenario = initScenarioOnWorld(w2, 'canal_venice_zero_car');
    const chosen2 = w2.getChosenCiv();
    chosen2.autoBuild = true;
    expect(isNoFossilAutoBuildActive(w2, chosen2, w2.chosenCivId)).toBe(true);

    // No-fossil guard blocks plasma_gasifier in waste selection even in Age III with clean_air + deficit
    chosen.era = 3;
    chosen.ordinances = { ...(chosen.ordinances ?? {}), clean_air: true };
    chosen.wasteDemandPerTick = 500;
    chosen.utilityLedger = {
      ...(chosen.utilityLedger ?? ({} as NonNullable<typeof chosen.utilityLedger>)),
      waste: {
        sources: [{ structure: 'landfill', count: 1, capacityPerTick: 100 }],
        landfills: [{ x: 10, y: 10, fillPct: 40 }],
        generatedPerTick: 500,
        disposalCapPerTick: 100,
        backlog: 90,
      } as unknown as NonNullable<typeof chosen.utilityLedger>['waste'],
    };
    expect(aiWasteBuildWanted(chosen, () => 0, true)).not.toBe('plasma_gasifier');

    // In-flight renewable plant prevents spamming duplicate solar_farms while first is building
    const pickedInFlight = chooseAiBuild(w, chosen, stat, sys, 300, {
      computer: false,
      tick: w.totalTicks + 1,
      pending: { solar_farm: 1 },
    });
    expect(pickedInFlight).not.toBe('solar_farm');
    expect(pickedInFlight).not.toBe('battery_park');
  });
});
