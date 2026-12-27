/**
 * Utilities overhaul, workstream C (docs/features/utilities-overhaul.md §2 "Trash"): collection vs disposal.
 * Landfills fill and stop at 100, a disposal shortfall shows as a backlog, recycling cuts generation by 30%,
 * a full landfill bulldozes into a park, landfillFill is saved, trucks leave from landfills, and the AI builds one.
 */
import { describe, expect, it } from 'vitest';
import { chooseAiBuild, createEmptyCounts, stepCivilizationsTick } from '../sim/civAi.ts';
import type { CitySystemsReport } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import { emptyUtilityLedger } from '../sim/utilities/ledger.ts';
import {
  INCINERATOR_UPKEEP_GOLD,
  LANDFILL_CAPACITY_TONS,
  aiWasteBuildWanted,
  disposalCapacityPerTick,
  LANDFILL_RETIRE_INTERVAL,
  landfillNuisanceScale,
  retireFullLandfills,
  wasteCollectionRadius,
} from '../sim/utilities/waste.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import type { Civilization, StructureType } from '../types.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

/** A flat, owned 30x30 arena at (30..59, 30..59), Age III, AI auto-build off. */
function arena(): WorldState {
  const w = cachedWorldFromKey('default', () => new WorldState());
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
    }
  }
  return w;
}

function finish(w: WorldState, st: StructureType): void {
  for (let y = 30; y < 60; y++) for (let x = 30; x < 60; x++) {
    const t = w.tiles[y][x];
    if (t.structure === st) t.buildProgress = 100;
  }
}

/** n finished houses in a block at x 33.., y 33.. (all within a landfill's / recycling centre's radius). */
function houses(w: WorldState, n: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    const x = 33 + (i % 10);
    const y = 33 + Math.floor(i / 10);
    const t = w.tiles[y][x];
    t.structure = 'house';
    t.hp = t.maxHp = 100;
    t.buildProgress = 100;
    out.push({ x, y });
  }
  return out;
}

function placeSite(w: WorldState, tool: 'civ_landfill' | 'civ_incinerator' | 'civ_sanitation', x: number, y: number, st: StructureType): void {
  const coords: { x: number; y: number }[] = [];
  if (tool === 'civ_landfill') {
    for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) coords.push({ x: x + dx, y: y + dy });
  } else {
    coords.push({ x, y });
  }
  expect(w.applyToolToTiles(tool, coords).appliedCount, st).toBe(1);
  finish(w, st);
}

function step(w: WorldState, n: number, pop = 400): void {
  const civ = w.getChosenCiv();
  for (let i = 0; i < n; i++) {
    civ.population = pop; // the trash tick needs a town of more than 24
    stepCivilizationsTick(w);
  }
}

function backlog(w: WorldState, pts: { x: number; y: number }[]): number {
  let s = 0;
  for (const p of pts) s += w.tiles[p.y][p.x].wasteLoad ?? 0;
  return s;
}

describe('trash disposal & landfills', () => {
  it('a landfill fills over ticks, stops accepting at 100 and then takes no more', () => {
    const w = arena();
    houses(w, 30); // 90 t per tick against an 800 t landfill
    placeSite(w, 'civ_landfill', 40, 41, 'landfill');
    const lf = w.tiles[41][40];
    step(w, 12);
    const early = lf.landfillFill ?? 0;
    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThan(5);
    // A landfill at its rate takes LANDFILL_CAPACITY_TONS / 800 ticks to fill; jump near the end.
    expect(LANDFILL_CAPACITY_TONS / 800).toBeGreaterThan(500);
    lf.landfillFill = 99.99;
    step(w, 4);
    expect(lf.landfillFill).toBe(100);
    expect(disposalCapacityPerTick(lf)).toBe(0);
    const civ = w.getChosenCiv();
    expect(civ.utilityLedger!.waste.landfills[0].fillPct).toBe(100);
    expect(civ.utilityLedger!.waste.disposalCapPerTick).toBe(0);
    step(w, 5);
    expect(lf.landfillFill).toBe(100); // never above 100
  });

  it('a disposal shortfall grows a backlog, and an incinerator clears it', () => {
    const w = arena();
    const hs = houses(w, 30);
    placeSite(w, 'civ_landfill', 40, 41, 'landfill');
    w.tiles[41][40].landfillFill = 100; // full: still collects (coverage) but disposes nothing
    step(w, 3);
    expect(w.getChosenCiv().wasteDisposalRatio).toBe(0);
    const start = backlog(w, hs);
    step(w, 10);
    const grown = backlog(w, hs);
    expect(grown).toBeGreaterThan(start + 30 * 3 * 5);
    expect(w.getChosenCiv().utilityLedger!.waste.backlog).toBeGreaterThan(0);

    placeSite(w, 'civ_incinerator', 44, 40, 'incinerator'); // 1,200 t/tick >= the 96 t demand
    step(w, 14);
    // the landfill and incinerator make trash too (3 t each): 96 t against 1,200 t/tick capacity
    expect(w.getChosenCiv().wasteDisposalRatio).toBeGreaterThan(0.9);
    expect(backlog(w, hs)).toBeLessThan(grown * 0.1);
  });

  it('partial disposal sheds less per tick (8 x capacity / demand)', () => {
    const w = arena();
    const fs: { x: number; y: number }[] = [];
    for (let dy = 0; dy < 14; dy++) {
      for (let dx = 0; dx < 20; dx++) {
        const x = 34 + dx;
        const y = 30 + dy;
        const t = w.tiles[y][x];
        t.structure = 'factory';
        t.hp = t.maxHp = 100;
        t.buildProgress = 100;
        fs.push({ x, y });
      }
    }
    placeSite(w, 'civ_landfill', 30, 30, 'landfill'); // 900 t intake of ~1,403 t (280x5 + 3) -> ratio ~0.64
    step(w, 6);
    const r = w.getChosenCiv().wasteDisposalRatio!;
    expect(r).toBeGreaterThan(0.6);
    expect(r).toBeLessThan(0.72);
    const b0 = backlog(w, fs);
    step(w, 20);
    // each covered factory: -8 r + 5 (1 - r) per tick = about -3.65 until it hits 0, so the pile does not run away
    expect(backlog(w, fs)).toBeLessThanOrEqual(b0 + 1);
  });

  it('a recycling centre cuts the trash its radius makes by 30%', () => {
    const base = arena();
    houses(base, 30);
    step(base, 3);
    const plain = base.getChosenCiv().wasteGeneratedPerTick!;
    expect(plain).toBeGreaterThanOrEqual(90); // the arena's 30 houses plus whatever else the civ owns

    const rec = arena();
    houses(rec, 30);
    placeSite(rec, 'civ_sanitation', 38, 40, 'recycling_center');
    step(rec, 3);
    const cut = rec.getChosenCiv().wasteGeneratedPerTick!;
    expect(plain - cut).toBeCloseTo(24.9, 0); // 31 buildings (30 houses + the centre itself) x 3 t x 30% less the centre's own 3 t new
    expect(rec.tiles[33][33].recycleCoverage).toBe(true);
  });

  it('bulldozing a FULL landfill leaves a park on all 9 tiles; a part-full one leaves bare land', () => {
    const full = arena();
    placeSite(full, 'civ_landfill', 40, 41, 'landfill');
    full.tiles[41][40].landfillFill = 100;
    expect(full.applyToolToTiles('smite_clear', [{ x: 41, y: 42 }]).appliedCount).toBeGreaterThan(0);
    for (let y = 41; y < 44; y++) for (let x = 40; x < 43; x++) {
      expect(full.tiles[y][x].structure, `${x},${y}`).toBe('park');
      expect(full.tiles[y][x].landfillFill).toBeUndefined();
    }
    // a drag across the whole footprint must not bulldoze the new park again
    const drag = arena();
    placeSite(drag, 'civ_landfill', 40, 41, 'landfill');
    drag.tiles[41][40].landfillFill = 100;
    const cells: { x: number; y: number }[] = [];
    for (let y = 41; y < 44; y++) for (let x = 40; x < 43; x++) cells.push({ x, y });
    drag.applyToolToTiles('smite_clear', cells);
    for (const c of cells) expect(drag.tiles[c.y][c.x].structure).toBe('park');

    const half = arena();
    placeSite(half, 'civ_landfill', 40, 41, 'landfill');
    half.tiles[41][40].landfillFill = 60;
    half.applyToolToTiles('smite_clear', [{ x: 40, y: 41 }]);
    for (let y = 41; y < 44; y++) for (let x = 40; x < 43; x++) {
      expect(half.tiles[y][x].structure).toBe('none');
      expect(half.tiles[y][x].landfillFill).toBeUndefined();
    }
  });

  it('landfillFill survives a save/load round trip mid-fill and keeps filling', () => {
    const w = arena();
    houses(w, 30);
    placeSite(w, 'civ_landfill', 40, 41, 'landfill');
    w.tiles[41][40].landfillFill = 40;
    step(w, 25);
    const fill = w.tiles[41][40].landfillFill!;
    expect(fill).toBeGreaterThan(40);
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.tiles[41][40].structure).toBe('landfill');
    expect(loaded.tiles[41][40].landfillFill).toBeCloseTo(fill, 1);
    loaded.getChosenCiv().population = 400;
    stepCivilizationsTick(loaded);
    stepCivilizationsTick(loaded);
    expect(loaded.tiles[41][40].landfillFill!).toBeGreaterThanOrEqual(fill - 0.05);
  });

  it('incinerators cost gold upkeep per tick', () => {
    const w = arena();
    houses(w, 30);
    placeSite(w, 'civ_incinerator', 44, 40, 'incinerator');
    step(w, 2);
    const civ = w.getChosenCiv();
    expect(civ.wasteUpkeepGoldPerTick).toBe(INCINERATOR_UPKEEP_GOLD);
  });

  it('sanitation trucks leave from a landfill (no recycling centre needed)', () => {
    const w = arena();
    houses(w, 30);
    placeSite(w, 'civ_landfill', 40, 41, 'landfill');
    const civ = w.getChosenCiv();
    civ.autoBuild = false;
    expect(w.units.some((u) => u.role === 'sanitation_truck')).toBe(false);
    step(w, 8);
    const trucks = w.units.filter((u) => u.civId === civ.id && u.role === 'sanitation_truck');
    expect(trucks.length).toBeGreaterThan(0);
    expect(trucks.some((u) => u.homeX >= 40 && u.homeX <= 42 && u.homeY >= 41 && u.homeY <= 43)).toBe(true);
  });
});

const QUIET_SYS = { waterStageActive: false, wateredPct: 100, avgPollution: 0, poweredPct: 100 } as CitySystemsReport;

describe('AI trash building', () => {
  function wishlist(civ: Civilization, w: WorldState, era: 1 | 2 | 3): Record<string, number> {
    civ.era = era;
    const stat = createEmptyCounts();
    stat.farms = 10;
    stat.aqueducts = 2;
    stat.powerPlants = 1;
    stat.halls = 2;
    stat.parks = 99;
    stat.cathedrals = stat.museums = stat.sanctums = stat.airports = stat.skyNeedles = 1;
    const pending: Partial<Record<StructureType, number>> = {};
    const skip = new Set<StructureType>(['dock', 'mine', 'lighthouse', 'service_plaza']);
    for (let i = 0; i < 600; i++) {
      const d = chooseAiBuild(w, civ, stat, QUIET_SYS, 120, { computer: false, pending, skip, tick: 1 });
      if (!d) break;
      pending[d] = (pending[d] ?? 0) + 1;
    }
    return pending as Record<string, number>;
  }

  it('wants a landfill in Age I when trash backs up and nothing disposes of it', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    civ.population = 80;
    civ.housingCap = 800;
    civ.wonderBuilt = true;
    civ.utilityLedger = emptyUtilityLedger();
    civ.utilityLedger.waste.backlog = 300;
    const want = wishlist(civ, w, 1);
    expect(want.landfill).toBeGreaterThanOrEqual(1);
    expect(want.incinerator ?? 0).toBe(0); // Age II+ only
  });

  it('builds nothing while disposal keeps up, an incinerator later when it does not, and a landfill to replace a full one', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    civ.population = 200;
    civ.era = 2;
    const L = (civ.utilityLedger = emptyUtilityLedger());
    L.waste.backlog = 100;
    const none = (): number => 0;
    expect(aiWasteBuildWanted(civ, none)).toBe('landfill'); // no site at all, trash piling
    L.waste.sources = [{ structure: 'landfill', count: 1, output: 60 }];
    L.waste.landfills = [{ x: 40, y: 41, fillPct: 20 }];
    L.waste.disposalCapPerTick = 60;
    civ.wasteDemandPerTick = 50;
    expect(aiWasteBuildWanted(civ, none)).toBeNull(); // keeping up
    civ.wasteDemandPerTick = 120; // demand outgrows capacity
    expect(aiWasteBuildWanted(civ, none)).toBe('incinerator');
    civ.era = 1;
    expect(aiWasteBuildWanted(civ, none)).toBe('landfill'); // Age I: only a dump
    civ.era = 2;
    civ.wasteDemandPerTick = 50;
    L.waste.landfills = [{ x: 40, y: 41, fillPct: 92 }]; // nearly full, no spare
    expect(aiWasteBuildWanted(civ, none)).toBe('incinerator');
    civ.era = 1;
    expect(aiWasteBuildWanted(civ, none)).toBe('landfill');
    // A copy already queued stops a second order.
    expect(aiWasteBuildWanted(civ, (st) => (st === 'landfill' ? 1 : 0))).toBeNull();
  });
});

describe('waste site reach and landfill nuisance', () => {
  it('each site type has its own collection radius, scaled by the Utilities budget with a floor', () => {
    expect(wasteCollectionRadius('landfill', 1)).toBe(40);
    expect(wasteCollectionRadius('recycling_center', 1)).toBe(38);
    expect(wasteCollectionRadius('incinerator', 1)).toBe(36);
    expect(wasteCollectionRadius('landfill', 1.2)).toBe(48);
    expect(wasteCollectionRadius('incinerator', 0.1)).toBe(18); // floor = ceil(base / 2)

    const w = arena();
    const civ = w.getChosenCiv();
    expect(w.applyToolToTiles('civ_incinerator', [{ x: 31, y: 31 }]).appliedCount).toBe(1);
    for (let y = 31; y < 34; y++) for (let x = 31; x < 34; x++) w.tiles[y][x].buildProgress = 100;
    const o = w.tiles[31][31];
    const r = wasteCollectionRadius('incinerator', 1);
    // Extend owned land east of the 30x30 arena so the wider radius isn't clipped by the border.
    for (let x = o.x; x <= o.x + r + 3; x++) {
      const t = w.tiles[o.y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
    }
    evaluateCitySystems(w);
    expect(w.tiles[o.y][o.x + r].sanitationCoverage).toBe(true);
    expect(w.tiles[o.y][o.x + r + 3].sanitationCoverage ?? false).toBe(false);
  });

  it('a landfill smells worse and depresses land value more as it fills', () => {
    const w = arena();
    const lfCoords: { x: number; y: number }[] = [];
    for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) lfCoords.push({ x: 44 + dx, y: 44 + dy });
    expect(w.applyToolToTiles('civ_landfill', lfCoords).appliedCount).toBe(1);
    for (let y = 44; y < 47; y++) for (let x = 44; x < 47; x++) w.tiles[y][x].buildProgress = 100;
    const lf = w.tiles[44][44];
    const probe = w.tiles[44][47]; // 3 tiles east: just outside the 3x3 footprint, inside the radius-4 smog
    lf.landfillFill = 0;
    expect(landfillNuisanceScale(lf)).toBeCloseTo(0.5, 5);
    evaluateCitySystems(w);
    const pollEmpty = probe.pollution ?? 0;
    const lvEmpty = probe.landValue ?? 0;
    lf.landfillFill = 100;
    expect(landfillNuisanceScale(lf)).toBeCloseTo(1.25, 5);
    evaluateCitySystems(w);
    expect(probe.pollution ?? 0).toBeGreaterThan(pollEmpty);
    expect(probe.landValue ?? 0).toBeLessThan(lvEmpty);
  });
});

describe('AI retires full landfills', () => {
  function twoDumps(secondFill: number): WorldState {
    const w = arena();
    const box = (ox: number, oy: number) => {
      const pts: { x: number; y: number }[] = [];
      for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) pts.push({ x: ox + dx, y: oy + dy });
      return pts;
    };
    expect(w.applyToolToTiles('civ_landfill', box(34, 34)).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_landfill', box(50, 50)).appliedCount).toBe(1);
    for (let y = 30; y < 60; y++) for (let x = 30; x < 60; x++) {
      if (w.tiles[y][x].structure === 'landfill') w.tiles[y][x].buildProgress = 100;
    }
    w.tiles[34][34].landfillFill = 100;
    w.tiles[50][50].landfillFill = secondFill;
    evaluateCitySystems(w);
    w.totalTicks = LANDFILL_RETIRE_INTERVAL * 3;
    return w;
  }

  it('caps a full landfill as a park once another one still has room', () => {
    const w = twoDumps(40);
    w.getChosenCiv().autoBuild = true;
    expect(retireFullLandfills(w)).toBe(1);
    for (let y = 34; y < 37; y++) for (let x = 34; x < 37; x++) expect(w.tiles[y][x].structure).toBe('park');
    expect(w.tiles[50][50].structure).toBe('landfill');
  });

  it('keeps it while it is the only place for trash, off-interval, or when auto-build is off', () => {
    const noSpare = twoDumps(100);
    noSpare.getChosenCiv().autoBuild = true;
    expect(retireFullLandfills(noSpare)).toBe(0);

    const offTick = twoDumps(40);
    offTick.getChosenCiv().autoBuild = true;
    offTick.totalTicks += 1;
    expect(retireFullLandfills(offTick)).toBe(0);

    const manual = twoDumps(40); // the arena turns auto-build off: a player's own city
    expect(retireFullLandfills(manual)).toBe(0);
    expect(manual.tiles[34][34].structure).toBe('landfill');
  });
});
