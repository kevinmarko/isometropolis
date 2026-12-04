/**
 * Workstream A (docs/features/utilities-overhaul.md section 2 "Power"): wind / solar / gas / nuclear output rules,
 * fuel billing, meltdowns + fallout (seeded, deterministic), capacity sums in the peak report and ledger, the save
 * round trip of the fallout field, and the AI's power-source choice.
 */
import { describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import {
  FALLOUT_PEAK,
  FALLOUT_TICKS,
  GAS_FUEL_GOLD,
  MELTDOWN_CHANCE_DAMAGED,
  NUCLEAR_UPKEEP_GOLD,
  WIND_NOISE,
  falloutPollution,
  gasPlantsFueled,
  meltdownChance,
  pickAiPowerSource,
  powerSourceCapacityMw,
  powerSourceFuelGold,
  solarFactor,
  tickPowerSources,
  windGust,
} from '../sim/utilities/power.ts';
import type { StructureType, Tile, ToolId } from '../types.ts';

/** A flat, owned 30x30 arena at (30..59, 30..59), Age III, AI auto-build off. */
function arena(): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.gold = 5000;
  civ.wood = 5000;
  civ.stone = 5000;
  for (let y = 30; y < 60; y++) {
    for (let x = 30; x < 60; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.resourceNode = 'none';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.waterPipe = false;
    }
  }
  return w;
}

const TOOL: Partial<Record<StructureType, ToolId>> = {
  gas_plant: 'civ_gas_plant',
  wind_turbine: 'civ_wind_turbine',
  solar_farm: 'civ_solar_farm',
  nuclear_plant: 'civ_nuclear_plant',
};

function place(w: WorldState, st: StructureType, x: number, y: number): Tile {
  const res = w.applyToolToTiles(TOOL[st]!, [{ x, y }]);
  expect(res.appliedCount, st).toBe(1);
  const t = w.tiles[y][x];
  for (let yy = y; yy < y + 3; yy++) for (let xx = x; xx < x + 3; xx++) {
    if (w.tiles[yy][xx].structure === st) w.tiles[yy][xx].buildProgress = 100;
  }
  return t;
}

describe('wind turbine', () => {
  it('hills x1.35, Winter x1.2, Summer x0.85 (gust noise divided out)', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const t = place(w, 'wind_turbine', 40, 40);
    w.totalTicks = 8;
    const gust = windGust(w, t);
    expect(gust).toBeGreaterThanOrEqual(1 - WIND_NOISE);
    expect(gust).toBeLessThanOrEqual(1 + WIND_NOISE);
    const mw = (): number => powerSourceCapacityMw(w, civ, t) / gust;
    w.season = 'Spring';
    t.elevation = 1;
    expect(mw()).toBeCloseTo(100, 1); // Age III base
    t.elevation = 2;
    expect(mw()).toBeCloseTo(100 * 1.35, 1);
    t.elevation = 1;
    w.season = 'Winter';
    expect(mw()).toBeCloseTo(100 * 1.2, 1);
    w.season = 'Summer';
    expect(mw()).toBeCloseTo(100 * 0.85, 1);
    t.elevation = 2;
    expect(mw()).toBeCloseTo(100 * 1.35 * 0.85, 1);
  });

  it('is deterministic: same tick and tile, same output; the era table is 25 / 60 / 100', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const t = place(w, 'wind_turbine', 40, 40);
    w.season = 'Spring';
    w.totalTicks = 40;
    expect(powerSourceCapacityMw(w, civ, t)).toBe(powerSourceCapacityMw(w, civ, t));
    const base = (era: number): number => {
      civ.era = era as 1 | 2 | 3;
      return powerSourceCapacityMw(w, civ, t) / windGust(w, t);
    };
    expect(base(1)).toBeCloseTo(25, 1);
    expect(base(2)).toBeCloseTo(60, 1);
    expect(base(3)).toBeCloseTo(100, 1);
  });
});

describe('solar farm', () => {
  it('900 MW at noon, 315 MW at midnight (35% battery storage), x0.65 in Winter', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const t = place(w, 'solar_farm', 40, 40);
    w.season = 'Spring';
    w.dayTime = 0.4;
    expect(powerSourceCapacityMw(w, civ, t)).toBeCloseTo(900, 1);
    w.dayTime = 0.0;
    expect(powerSourceCapacityMw(w, civ, t)).toBeCloseTo(315, 1);
    w.dayTime = 0.95;
    expect(solarFactor(w)).toBeCloseTo(0.35, 5);
    w.dayTime = 0.4;
    w.season = 'Winter';
    expect(powerSourceCapacityMw(w, civ, t)).toBeCloseTo(585, 1);
    w.dayTime = 0.0;
    expect(powerSourceCapacityMw(w, civ, t)).toBeCloseTo(204.75, 1);
  });

  it('feeds the peak report at full output by day and 35% storage at night', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    place(w, 'solar_farm', 40, 40);
    w.season = 'Spring';
    w.dayTime = 0.4;
    evaluateCitySystems(w);
    const dayCap = civ.utilityPeakReport!.effectivePowerCap;
    expect(dayCap).toBeGreaterThanOrEqual(900);
    expect(civ.utilityLedger!.power.sources.find((s) => s.structure === 'solar_farm')!.output).toBeCloseTo(900, 0);
    w.dayTime = 0.0;
    evaluateCitySystems(w);
    expect(civ.utilityPeakReport!.effectivePowerCap).toBeCloseTo(315, 0);
    expect(civ.utilityLedger!.power.sources.find((s) => s.structure === 'solar_farm')!.output).toBeCloseTo(315, 0);
  });
});

describe('gas plant', () => {
  it('pays fuel each tick, and its output is 0 when the civ is broke', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const t = place(w, 'gas_plant', 40, 40);
    evaluateCitySystems(w);
    expect(civ.utilityPeakReport!.effectivePowerCap).toBeGreaterThanOrEqual(1000);
    expect(powerSourceFuelGold(w, civ, t)).toBe(GAS_FUEL_GOLD[3]);
    expect(civ.utilityLedger!.power.fuelGoldPerTick).toBeCloseTo(GAS_FUEL_GOLD[3], 5);

    // Billing: once per tick, however many times citySystems runs that tick.
    civ.gold = 100;
    w.totalTicks = 10;
    tickPowerSources(w, civ, [t]);
    tickPowerSources(w, civ, [t]);
    expect(civ.gold).toBeCloseTo(100 - GAS_FUEL_GOLD[3], 5);
    w.totalTicks = 11;
    tickPowerSources(w, civ, [t]);
    expect(civ.gold).toBeCloseTo(100 - 2 * GAS_FUEL_GOLD[3], 5);

    // Broke: no fuel, no output, nothing billed (gold never goes negative).
    civ.gold = 0;
    w.totalTicks = 12;
    expect(powerSourceCapacityMw(w, civ, t)).toBe(0);
    tickPowerSources(w, civ, [t]);
    expect(civ.gold).toBe(0);
    evaluateCitySystems(w);
    expect(civ.utilityPeakReport!.effectivePowerCap).toBe(0);
    expect(civ.utilityLedger!.power.sources.find((s) => s.structure === 'gas_plant')!.output).toBe(0);

    // Gold comes back, power comes back (next tick: tick 12 was already settled as "0 plants fueled").
    civ.gold = 50;
    w.totalTicks = 13;
    expect(powerSourceCapacityMw(w, civ, t)).toBe(1000);
  });

  it('with gold for only some plants, the unpaid ones make 0 MW and are not billed', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const a = place(w, 'gas_plant', 36, 36);
    const b = place(w, 'gas_plant', 44, 36);
    const c = place(w, 'gas_plant', 52, 36);
    const fuel = GAS_FUEL_GOLD[3];
    civ.gold = fuel * 2 + 0.5; // enough for exactly two
    w.totalTicks = 20;
    expect(gasPlantsFueled(w, civ)).toBe(2);
    expect(powerSourceCapacityMw(w, civ, a, 0)).toBe(1000);
    expect(powerSourceCapacityMw(w, civ, b, 1)).toBe(1000);
    expect(powerSourceCapacityMw(w, civ, c, 2)).toBe(0);
    tickPowerSources(w, civ, [a, b, c]);
    expect(civ.gold).toBeCloseTo(0.5, 5);
    // Later passes in the same tick see the post-bill gold but still agree with what was paid.
    expect(gasPlantsFueled(w, civ)).toBe(2);
    // The full pipeline: 2 x 1000 MW, not 3.
    civ.gold = fuel * 2 + 0.5;
    w.totalTicks = 21;
    evaluateCitySystems(w);
    const gas = civ.utilityLedger!.power.sources.find((s) => s.structure === 'gas_plant')!;
    expect(gas.count).toBe(3);
    // Ledger output is MW x the Utilities budget multiplier: 2 plants' worth, never 3.
    expect(gas.output).toBeGreaterThan(0);
    expect(gas.output).toBeLessThan(3 * 1000);
  });

  it('the billing guard is saved: the first pass after loading does not bill the same tick again', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const t = place(w, 'gas_plant', 40, 40);
    civ.gold = 100;
    w.totalTicks = 30;
    tickPowerSources(w, civ, [t]);
    expect(civ.gold).toBeCloseTo(100 - GAS_FUEL_GOLD[3], 5);
    const loaded = WorldState.deserialize(w.serialize());
    const civ2 = loaded.getChosenCiv();
    expect(civ2.powerBilledTick).toBe(30);
    const before = civ2.gold;
    const t2 = loaded.tiles[40][40];
    loaded.totalTicks = 30;
    tickPowerSources(loaded, civ2, [t2]);
    expect(civ2.gold).toBe(before);
  });

  it('is 360 MW in Age II', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const t = place(w, 'gas_plant', 40, 40);
    civ.era = 2;
    expect(powerSourceCapacityMw(w, civ, t)).toBe(360);
  });
});

describe('nuclear plant', () => {
  function nuclear(w: WorldState): Tile {
    const t = place(w, 'nuclear_plant', 40, 40);
    t.hp = t.maxHp;
    return t;
  }

  /** First tick in 1..max at which a meltdown happens, or -1. */
  function firstMeltdown(w: WorldState, t: Tile, max: number): number {
    const civ = w.getChosenCiv();
    for (let tick = 1; tick <= max; tick++) {
      w.totalTicks = tick;
      civ.gold = 5000;
      tickPowerSources(w, civ, [t]);
      if (w.tiles[40][40].structure === 'ruins') return tick;
    }
    return -1;
  }

  it('is 3200 MW with an upkeep of gold per tick', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const t = nuclear(w);
    expect(powerSourceCapacityMw(w, civ, t)).toBe(3200);
    expect(powerSourceFuelGold(w, civ, t)).toBe(NUCLEAR_UPKEEP_GOLD);
    civ.gold = 100;
    w.totalTicks = 3;
    tickPowerSources(w, civ, [t]);
    expect(civ.gold).toBeCloseTo(100 - NUCLEAR_UPKEEP_GOLD, 5);
  });

  it('a healthy, funded plant never melts down', () => {
    const w = arena();
    const t = nuclear(w);
    expect(meltdownChance(w.getChosenCiv(), t)).toBe(0);
    expect(firstMeltdown(w, t, 4000)).toBe(-1);
    expect(w.tiles[40][40].structure).toBe('nuclear_plant');
  });

  it('a damaged plant (HP < 40%) melts down eventually, deterministically, and leaves fallout', () => {
    const run = (): { tick: number; w: WorldState } => {
      const w = arena();
      const t = nuclear(w);
      t.hp = Math.floor(t.maxHp * 0.39);
      expect(meltdownChance(w.getChosenCiv(), t)).toBe(MELTDOWN_CHANCE_DAMAGED);
      return { tick: firstMeltdown(w, t, 6000), w };
    };
    const a = run();
    const b = run();
    expect(a.tick).toBeGreaterThan(0);
    expect(a.tick).toBe(b.tick); // seeded: same world, same tick
    const w = a.w;
    for (let y = 40; y < 43; y++) for (let x = 40; x < 43; x++) {
      expect(w.tiles[y][x].structure).toBe('ruins');
      expect(w.tiles[y][x].multiTileOrigin ?? null).toBeNull();
    }
    const prim = w.tiles[40][40];
    expect(prim.falloutUntil).toBe(a.tick + FALLOUT_TICKS);
    expect(falloutPollution(prim, a.tick)).toBeCloseTo(FALLOUT_PEAK, 5);
    expect(falloutPollution(prim, a.tick + FALLOUT_TICKS / 2)).toBeCloseTo(FALLOUT_PEAK / 2, 5);
    expect(falloutPollution(prim, a.tick + FALLOUT_TICKS)).toBe(0);
    expect(w.chronicle.some((c) => c.text.includes('Meltdown'))).toBe(true);
  });

  it('an underfunded Utilities budget (< 70%) is also enough', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const t = nuclear(w);
    civ.budget = { ...(civ.budget as object), utilities: 60 } as typeof civ.budget;
    expect(meltdownChance(civ, t)).toBeGreaterThan(0);
    expect(firstMeltdown(w, t, 6000)).toBeGreaterThan(0);
  });

  it('never melts down with the disasters crisis switched off', () => {
    const w = arena();
    const t = nuclear(w);
    t.hp = 1;
    w.crisisSettings = { ...w.crisisSettings, disasters: false };
    expect(firstMeltdown(w, t, 4000)).toBe(-1);
  });

  it('fallout raises pollution around the ruins, survives save/load, and fades', () => {
    const w = arena();
    const t = nuclear(w);
    t.hp = 1;
    expect(firstMeltdown(w, t, 6000)).toBeGreaterThan(0);
    const tick = w.totalTicks;
    evaluateCitySystems(w);
    expect(w.tiles[43][43].pollution ?? 0).toBeGreaterThan(5);
    expect(w.tiles[41][47].pollution ?? 0).toBeGreaterThan(0); // radius 10 reaches
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.tiles[40][40].structure).toBe('ruins');
    expect(loaded.tiles[40][40].falloutUntil).toBe(tick + FALLOUT_TICKS);
    // Later the fallout is gone.
    w.totalTicks = tick + FALLOUT_TICKS + 5;
    evaluateCitySystems(w);
    expect(w.tiles[43][43].pollution ?? 0).toBeLessThan(2);
  });
});

describe('capacity sum', () => {
  it('adds every source type into effectivePowerCap and the ledger', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    place(w, 'gas_plant', 32, 32);
    place(w, 'nuclear_plant', 40, 40);
    place(w, 'solar_farm', 50, 50);
    place(w, 'wind_turbine', 35, 50);
    w.season = 'Spring';
    w.dayTime = 0.4;
    evaluateCitySystems(w);
    const L = civ.utilityLedger!.power;
    const sum = L.sources.reduce((s, l) => s + l.output, 0);
    expect(sum).toBeGreaterThan(1000 + 3200 + 900);
    expect(L.supplyMw).toBeCloseTo(sum, 0);
    expect(civ.utilityPeakReport!.effectivePowerCap).toBeGreaterThanOrEqual(L.supplyMw);
    expect(L.fuelGoldPerTick).toBeCloseTo(GAS_FUEL_GOLD[3] + NUCLEAR_UPKEEP_GOLD, 5);
  });
});

describe('AI power choice', () => {
  function choose(
    civSetup: (c: ReturnType<WorldState['getChosenCiv']>) => void,
    opts: { era: number; poll?: number; skip?: StructureType[]; unfinished?: Partial<Record<StructureType, number>> }
  ): StructureType | null {
    const w = arena();
    const civ = w.getChosenCiv();
    civSetup(civ);
    let out: StructureType | null = null;
    pickAiPowerSource(
      (t, cond) => {
        if (out === null && (typeof cond === 'function' ? cond() : cond)) out = t;
      },
      civ,
      opts.era,
      opts.poll ?? 0,
      new Set(opts.skip ?? []),
      {},
      opts.unfinished ?? {},
      true
    );
    return out;
  }

  it('Age I stays on coal; Age II picks gas when rich and clean, wind when poor or smoggy', () => {
    expect(choose((c) => (c.gold = 900), { era: 1 })).toBe('power_plant');
    expect(choose((c) => (c.gold = 900), { era: 2 })).toBe('gas_plant');
    expect(choose((c) => (c.gold = 60), { era: 2 })).toBe('wind_turbine');
    expect(choose((c) => (c.gold = 900), { era: 2, poll: 30 })).toBe('wind_turbine');
  });

  it('Age III picks nuclear when rich, solar when merely comfortable; skips fall through; no stacking', () => {
    expect(choose((c) => (c.gold = 900), { era: 3 })).toBe('nuclear_plant');
    expect(choose((c) => (c.gold = 300), { era: 3 })).toBe('solar_farm');
    expect(choose((c) => (c.gold = 900), { era: 3, skip: ['nuclear_plant'] })).toBe('solar_farm');
    expect(choose((c) => (c.gold = 900), { era: 3, skip: ['nuclear_plant', 'solar_farm', 'gas_plant', 'wind_turbine'] })).toBe(
      'power_plant'
    );
    expect(choose((c) => (c.gold = 900), { era: 3, unfinished: { solar_farm: 1 } })).toBe('power_plant');
  });
});
