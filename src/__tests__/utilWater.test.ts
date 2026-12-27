/**
 * Utilities overhaul, workstream B (docs/features/utilities-overhaul.md §2 "Water" / "Sewage"): well / pump /
 * tower / treatment output, the aqueduct balance fix, outfall contamination (+ save/load) and untreated sewage.
 */
import { describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { chooseAiBuild, createEmptyCounts, pickAiWaterBuild, stepCivilizationsTick } from '../sim/civAi.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';
import {
  WATER_CFG,
  sewageHealthPenalty,
  sewagePlagueMult,
  towersCoverCity,
  waterSourceResidents,
  waterTowerBufferPct,
} from '../sim/utilities/water.ts';
import type { CivStructureCounts } from '../sim/civAi.ts';
import type { CitySystemsReport } from '../sim/citySystems.ts';
import type { StructureType, Tile } from '../types.ts';

/** A flat, owned 30x30 arena at (30..59, 30..59), Age III, AI auto-build off. */
function arena(): WorldState {
  const w = cachedWorldFromKey('utilWater:default', () => new WorldState());
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;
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
      t.waterContam = undefined;
    }
  }
  return w;
}

/** Turns column x0..x0+1 of rows y0..y0+h-1 into shallow lake water. */
function lake(w: WorldState, x0: number, y0: number, h: number): void {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + 2; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'water';
      t.elevation = 0;
    }
  }
}

function put(w: WorldState, x: number, y: number, st: StructureType): Tile {
  const t = w.tiles[y][x];
  t.structure = st;
  t.ownerCivId = w.getChosenCiv().id;
  t.structureEra = 3;
  t.level = 1;
  t.maxHp = STRUCTURE_DEFS[st].maxHp;
  t.hp = t.maxHp;
  t.buildProgress = 100;
  return t;
}

/** Some finished houses so the water check has buildings to pressurise. */
function addHouses(w: WorldState, n = 8): void {
  for (let i = 0; i < n; i++) put(w, 31 + i, 31, 'house');
}

function setPop(w: WorldState, pop: number): void {
  const civ = w.getChosenCiv();
  civ.population = pop;
  civ.residents = pop;
}

/** Largest population (searched upward from 100) that still reads `pressurized`. */
function maxPressurizedPop(w: WorldState, season: 'Spring' | 'Summer'): number {
  const civ = w.getChosenCiv();
  w.season = season;
  w.dayTime = 0.45;
  let lo = 100;
  let hi = 20000;
  while (hi - lo > 8) {
    const mid = Math.round((lo + hi) / 2);
    setPop(w, mid);
    evaluateCitySystems(w);
    if (civ.utilityPeakReport!.waterStatus === 'pressurized') lo = mid;
    else hi = mid;
  }
  return lo;
}

describe('water sources (well / pump / treatment)', () => {
  it('a well serves 350 residents, halved when local pollution is above 40', () => {
    const w = arena();
    const well = put(w, 45, 45, 'water_well');
    well.pollution = 10;
    expect(waterSourceResidents(w, null, well)).toBe(350);
    well.pollution = 40;
    expect(waterSourceResidents(w, null, well)).toBe(350);
    well.pollution = 41;
    expect(waterSourceResidents(w, null, well)).toBe(175);
    well.pollution = 90;
    expect(waterSourceResidents(w, null, well)).toBe(175);
  });

  it('a pump loses output to contaminated intake water; a treatment plant does not', () => {
    const w = arena();
    lake(w, 38, 36, 12); // water at x=38..39, rows 36..47
    const pump = put(w, 40, 40, 'water_pump');
    expect(waterSourceResidents(w, null, pump)).toBe(2500);
    w.tiles[40][39].waterContam = 40;
    expect(waterSourceResidents(w, null, pump)).toBe(1500);
    w.tiles[40][39].waterContam = 100;
    expect(waterSourceResidents(w, null, pump)).toBe(0);

    const plant = put(w, 40, 44, 'water_treatment');
    for (let y = 36; y < 48; y++) for (let x = 38; x < 40; x++) w.tiles[y][x].waterContam = 100;
    expect(waterSourceResidents(w, null, plant)).toBe(6000);
    // the ledger line shows the contaminated pump's reduced output
    for (let y = 36; y < 48; y++) for (let x = 38; x < 40; x++) w.tiles[y][x].waterContam = 50;
    evaluateCitySystems(w);
    const line = w.getChosenCiv().utilityLedger!.water.sources.find((s) => s.structure === 'water_pump');
    expect(line!.output).toBeCloseTo(1250, 0);
    expect(w.getChosenCiv().utilityLedger!.water.contaminatedPumps).toBe(1);
    for (let y = 36; y < 48; y++) for (let x = 38; x < 40; x++) w.tiles[y][x].waterContam = undefined;
    evaluateCitySystems(w);
    expect(w.getChosenCiv().utilityLedger!.water.contaminatedPumps).toBe(0);
  });

  it("the ledger's water supply / demand are the pressure check's own totals (towns, spring, towers included)", () => {
    const w = arena();
    addHouses(w);
    put(w, 45, 45, 'water_well');
    put(w, 50, 50, 'water_tower');
    setPop(w, 3000);
    evaluateCitySystems(w);
    const civ = w.getChosenCiv();
    const peak = civ.utilityPeakReport!;
    expect(peak.waterSupplyResidents).toBeGreaterThan(350); // more than the well alone: towns + tower buffer
    expect(civ.utilityLedger!.water.supplyResidents).toBe(peak.waterSupplyResidents);
    expect(civ.utilityLedger!.water.demandResidents).toBe(peak.waterDemandResidents);
  });
});

describe('water towers', () => {
  it('buffer +10% each, capped at +40%', () => {
    expect(waterTowerBufferPct(0)).toBe(0);
    expect(waterTowerBufferPct(1)).toBe(10);
    expect(waterTowerBufferPct(4)).toBe(40);
    expect(waterTowerBufferPct(9)).toBe(40);

    const mk = (towers: number): number => {
      const w = arena();
      addHouses(w);
      for (let i = 0; i < towers; i++) put(w, 40 + i, 50, 'water_tower');
      return maxPressurizedPop(w, 'Spring');
    };
    const base = mk(0);
    const one = mk(1);
    const four = mk(4);
    const six = mk(6);
    expect(one / base).toBeGreaterThan(1.08);
    expect(one / base).toBeLessThan(1.12);
    expect(four / base).toBeGreaterThan(1.38);
    expect(four / base).toBeLessThan(1.42);
    expect(six).toBe(four); // the cap holds
  });

  it('about one tower per 3,000 residents stops Summer drawdown', () => {
    expect(towersCoverCity(0, 100)).toBe(false);
    expect(towersCoverCity(1, 3000)).toBe(true);
    expect(towersCoverCity(1, 3001)).toBe(false);
    expect(towersCoverCity(2, 6000)).toBe(true);

    // Pick a population that is in drawdown without a tower and still over 0.95 load WITH its +10% buffer.
    const probe = arena();
    addHouses(probe);
    const popAtLimit = maxPressurizedPop(probe, 'Summer');
    const pop = Math.round(popAtLimit * 1.17);

    const without = arena();
    addHouses(without);
    setPop(without, pop);
    without.season = 'Summer';
    evaluateCitySystems(without);
    expect(without.getChosenCiv().utilityPeakReport!.waterStatus).toBe('summer_drawdown');

    const withTower = arena();
    addHouses(withTower);
    put(withTower, 40, 50, 'water_tower');
    setPop(withTower, pop);
    withTower.season = 'Summer';
    evaluateCitySystems(withTower);
    expect(withTower.getChosenCiv().utilityPeakReport!.waterStatus).toBe('pressurized');
  });
});

describe('aqueduct balance fix', () => {
  it('a 20-tile aqueduct run is one 1,500-resident spring, not 30,000 residents', () => {
    const one = arena();
    addHouses(one);
    put(one, 40, 50, 'aqueduct');
    const run = arena();
    addHouses(run);
    for (let i = 0; i < 20; i++) put(run, 40 + i, 50, 'aqueduct');
    const pOne = maxPressurizedPop(one, 'Spring');
    const pRun = maxPressurizedPop(run, 'Spring');
    // 19 extra pipe tiles add only 4 each (76 residents), not 19 x 1,500
    expect(pRun - pOne).toBeLessThan(120);
    expect(pRun).toBeLessThan(4000);
    const civ = run.getChosenCiv();
    setPop(run, 6000);
    run.season = 'Spring';
    evaluateCitySystems(run);
    expect(civ.utilityPeakReport!.waterStatus).not.toBe('pressurized');
  });

  it('Age I cities have no water check, so they still work', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    civ.era = 1;
    addHouses(w);
    put(w, 40, 50, 'aqueduct');
    setPop(w, 400);
    evaluateCitySystems(w);
    expect(civ.utilityPeakReport!.waterStatus).toBe('pressurized');
  });
});

describe('sewage outfall contamination', () => {
  it('contaminates nearby water (fading with distance), spares far water, and survives save/load', () => {
    const w = arena();
    lake(w, 38, 30, 30); // water at x=38..39, rows 30..59
    put(w, 40, 40, 'sewage_outfall');
    for (let i = 0; i < 12; i++) {
      w.totalTicks += 1;
      evaluateCitySystems(w);
    }
    const near = w.tiles[40][39].waterContam ?? 0;
    const mid = w.tiles[44][39].waterContam ?? 0;
    const far = w.tiles[52][39].waterContam; // 12 tiles away: outside r8
    expect(near).toBeGreaterThan(20);
    expect(near).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(0);
    expect(far).toBeUndefined();

    // (loading re-runs the city systems, so drop the outfall first or it would keep adding contamination)
    w.tiles[40][40].structure = 'none';
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.tiles[40][39].waterContam).toBeCloseTo(near, 0);
    expect(loaded.tiles[44][39].waterContam).toBeCloseTo(mid, 0);
    expect(loaded.tiles[52][39].waterContam).toBeUndefined();
  });

  it('spreads and decays once per world tick however often the city systems run', () => {
    const run = (evals: number): number => {
      const w = arena();
      lake(w, 38, 30, 30);
      put(w, 40, 40, 'sewage_outfall');
      w.totalTicks += 1;
      for (let i = 0; i < evals; i++) evaluateCitySystems(w);
      return w.tiles[40][39].waterContam ?? 0;
    };
    expect(run(3)).toBe(run(1));
    expect(run(1)).toBeGreaterThan(0);
  });

  it('contamination decays slowly once the outfall is gone, and a pump nearby recovers', () => {
    const w = arena();
    lake(w, 38, 30, 30);
    const outfall = put(w, 40, 40, 'sewage_outfall');
    const pump = put(w, 40, 42, 'water_pump');
    for (let i = 0; i < 15; i++) {
      w.totalTicks += 1;
      evaluateCitySystems(w);
    }
    const dirty = waterSourceResidents(w, null, pump);
    expect(dirty).toBeLessThan(2500);
    outfall.structure = 'none';
    const before = w.tiles[40][39].waterContam!;
    for (let i = 0; i < 5; i++) {
      w.totalTicks += 1;
      evaluateCitySystems(w);
    }
    const after = w.tiles[40][39].waterContam!;
    expect(after).toBeLessThan(before);
    expect(before - after).toBeLessThan(WATER_CFG.decayPerTick * 5 + 0.6); // slow
    expect(waterSourceResidents(w, null, pump)).toBeGreaterThan(dirty);
  });
});

describe('untreated sewage', () => {
  function sewageWorld(withTreatment: boolean): WorldState {
    const w = arena();
    for (let i = 0; i < 24; i++) put(w, 31 + (i % 12), 31 + Math.floor(i / 12) * 2, 'house');
    setPop(w, 150);
    if (withTreatment) put(w, 50, 50, 'sewage_plant');
    return w;
  }

  it('Age II+, pop >= 60, demand > capacity: stress, health penalty, plague multiplier', () => {
    const bad = sewageWorld(false);
    const good = sewageWorld(true);
    for (const w of [bad, good]) {
      evaluateCitySystems(w);
      evaluateCitySystems(w); // the ledger feeds the stress one tick later
    }
    const cb = bad.getChosenCiv();
    const cg = good.getChosenCiv();
    expect(cb.utilityLedger!.sewage.untreatedPct).toBe(100);
    expect(cg.utilityLedger!.sewage.untreatedPct).toBe(0);
    expect(cb.sewageStress).toBe(1);
    expect(cg.sewageStress).toBe(0);
    expect(sewageHealthPenalty(cb)).toBe(7);
    expect(sewageHealthPenalty(cg)).toBe(0);
    expect(sewagePlagueMult(cb)).toBeCloseTo(3, 5);
    expect(sewagePlagueMult(cg)).toBe(1);
  });

  it('lowers civ health versus a treated city', () => {
    const run = (withTreatment: boolean): number => {
      const w = sewageWorld(withTreatment);
      const civ = w.getChosenCiv();
      civ.health = 90;
      for (let i = 0; i < 6; i++) {
        setPop(w, 150);
        stepCivilizationsTick(w);
      }
      return civ.health;
    };
    expect(run(false)).toBeLessThan(run(true));
  });

  it('does not apply in Age I or below 60 residents, and never adds a UtilityShortage', () => {
    const young = sewageWorld(false);
    young.getChosenCiv().era = 1;
    evaluateCitySystems(young);
    evaluateCitySystems(young);
    expect(young.getChosenCiv().sewageStress).toBe(0);
    const tiny = sewageWorld(false);
    setPop(tiny, 40);
    evaluateCitySystems(tiny);
    evaluateCitySystems(tiny);
    expect(tiny.getChosenCiv().sewageStress).toBe(0);
    // sewage is not a per-tile missing utility
    const bad = sewageWorld(false);
    evaluateCitySystems(bad);
    const missing = new Set<string>();
    for (let y = 30; y < 60; y++) for (let x = 30; x < 60; x++) missing.add(String(bad.tiles[y][x].missingUtility));
    expect([...missing].some((m) => /sewage|sewer/.test(m))).toBe(false);
  });
});

describe('AI water & sewage picks', () => {
  const stat = { unfinished: {} } as unknown as CivStructureCounts;
  const site = { x: 0, y: 0 } as unknown as Tile;
  const siteFor = (): Tile | null => site;

  function aiCiv(era: 1 | 2 | 3, pop: number): ReturnType<WorldState['getChosenCiv']> {
    const w = cachedWorldFromKey('utilWater:default', () => new WorldState());
    const civ = w.getChosenCiv();
    civ.era = era;
    civ.population = pop;
    civ.utilityLedger = {
      power: { sources: [], supplyMw: 0, demandMw: 0, fuelGoldPerTick: 0 },
      water: { sources: [], supplyResidents: 0, demandResidents: pop, towerCount: 0, contaminatedPumps: 0 },
      sewage: { sources: [], capacityResidents: 0, demandResidents: pop, untreatedPct: 0 },
      waste: { sources: [], generatedPerTick: 0, disposalCapPerTick: 0, backlog: 0, landfills: [] },
    };
    return civ;
  }

  it('builds a sewage outfall (Age II) or plant (Age III) while sewage is untreated', () => {
    const c2 = aiCiv(2, 200);
    expect(pickAiWaterBuild(c2, stat, {}, undefined, siteFor)).toBeNull();
    c2.utilityLedger!.sewage.untreatedPct = 100;
    expect(pickAiWaterBuild(c2, stat, {}, undefined, siteFor)).toBe('sewage_outfall');
    expect(pickAiWaterBuild(c2, stat, { sewage_outfall: 1 }, undefined, siteFor)).toBeNull(); // one at a time
    const c3 = aiCiv(3, 200);
    c3.utilityLedger!.sewage.untreatedPct = 60;
    expect(pickAiWaterBuild(c3, stat, {}, undefined, siteFor)).toBe('sewage_plant');
    // an unaffordable plant (skipped by the build loop) falls back to an outfall
    expect(pickAiWaterBuild(c3, stat, {}, new Set<StructureType>(['sewage_plant']), siteFor)).toBe('sewage_outfall');
    expect(pickAiWaterBuild(aiCiv(1, 200), stat, {}, undefined, siteFor)).toBeNull();
  });

  it('builds pumps / wells / towers while water pressure is short', () => {
    const c = aiCiv(2, 1200);
    c.utilityPeakReport = { waterStatus: 'low_pressure' } as never;
    expect(pickAiWaterBuild(c, stat, {}, undefined, siteFor)).toBe('water_pump');
    expect(pickAiWaterBuild(c, stat, {}, undefined, () => null)).toBe('water_well'); // landlocked
    c.utilityPeakReport = { waterStatus: 'summer_drawdown' } as never;
    expect(pickAiWaterBuild(c, stat, {}, undefined, siteFor)).toBe('water_tower');
    c.utilityPeakReport = { waterStatus: 'pressurized' } as never;
    expect(pickAiWaterBuild(c, stat, {}, undefined, siteFor)).toBeNull();
  });

  it('the wishlist (chooseAiBuild) reaches the new water and sewage kinds', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    civ.era = 3;
    civ.population = 400;
    civ.housingCap = 4000;
    civ.wonderBuilt = true;
    civ.utilityLedger = aiCiv(3, 400).utilityLedger;
    civ.utilityLedger!.sewage.untreatedPct = 100;
    civ.utilityPeakReport = { waterStatus: 'low_pressure' } as never;
    const stat = createEmptyCounts();
    stat.farms = 10;
    stat.halls = 2;
    stat.aqueducts = 2;
    stat.powerPlants = 1;
    stat.parks = 99;
    const sys = { waterStageActive: false, wateredPct: 100, avgPollution: 0, poweredPct: 100 } as CitySystemsReport;
    const probed: StructureType[] = ['dock', 'mine', 'lighthouse', 'service_plaza'];
    const pending: Partial<Record<StructureType, number>> = {};
    const skip = new Set<StructureType>(probed);
    const seen = new Set<StructureType>();
    for (let i = 0; i < 300; i++) {
      const d = chooseAiBuild(w, civ, stat, sys, 120, { computer: true, pending, skip, tick: 1, siteFor: siteFor });
      if (!d) break;
      seen.add(d);
      pending[d] = (pending[d] ?? 0) + 1;
    }
    expect(seen.has('sewage_plant')).toBe(true);
    expect(seen.has('water_pump')).toBe(true);
  });
});
