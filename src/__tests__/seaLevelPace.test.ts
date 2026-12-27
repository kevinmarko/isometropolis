import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { PACE_YEAR_TICKS } from '../sim/calendar.ts';
import {
  SEA_LEVEL_KING_TIDE_CM,
  SEA_LEVEL_OLD_SAVE_CAP_CM,
  SEA_LEVEL_SURGE_CM,
  SEA_RISE_MAX_CM_PER_TICK,
  climateCauseLines,
  seaLevelDeltaPerTick,
  stepSeaLevelTick,
} from '../sim/seaLevel.ts';
import type { StructureType } from '../types.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

/** `count` of each listed building for `civId`, laid along row `y`. */
function build(w: WorldState, civId: number, y: number, buildings: ReadonlyArray<[StructureType, number]>): void {
  let x = 10;
  for (const [structure, count] of buildings) {
    for (let i = 0; i < count; i++, x += 2) {
      const t = w.tiles[y][x];
      t.ownerCivId = civId;
      t.structure = structure;
      t.level = 1;
      t.buildProgress = 100;
    }
  }
}

/** A world with nothing that emits or removes carbon: the towns and their halls stand, rivals included. */
function quietWorld(): WorldState {
  const w = new WorldState('living_pantheon', 5201);
  for (const row of w.tiles) {
    for (const t of row) {
      if (t.structure === 'town_hall') continue;
      t.structure = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      if (t.terrain === 'forest') t.terrain = 'grass';
    }
  }
  return w;
}

/** A quiet world where the player is the only realm, with `count` of each listed building. */
function worldWith(buildings: ReadonlyArray<[StructureType, number]>): WorldState {
  const w = quietWorld();
  for (const c of w.civs) if (c.id !== w.chosenCivId) c.isAlive = false;
  build(w, w.chosenCivId, 20, buildings);
  return w;
}

describe('The sea rises over decades, not minutes', () => {
  it('net carbon of 10 reaches 60 cm no earlier than pace year 15', () => {
    // five coal plants and two manufactories: 10.1 net
    const w = worldWith([
      ['power_plant', 5],
      ['factory', 2],
    ]);
    expect(stepSeaLevelTick(w, false).netCarbonPerTick).toBeCloseTo(10.1, 1);
    // nothing changes from tick to tick here, so a short run gives the rate
    const sample = 100;
    for (let i = 0; i < sample; i++) stepSeaLevelTick(w, true);
    const ticks = SEA_LEVEL_KING_TIDE_CM / (w.seaLevelCm / sample);
    expect(ticks).toBeGreaterThanOrEqual(15 * PACE_YEAR_TICKS);
    expect(ticks).toBeLessThanOrEqual(30 * PACE_YEAR_TICKS);
  });

  it('a very dirty world meets king tides near year 20 and building damage near year 35', () => {
    const fastest = seaLevelDeltaPerTick(10_000);
    expect(fastest).toBe(SEA_RISE_MAX_CM_PER_TICK);
    const yearOf = (cm: number): number => cm / fastest / PACE_YEAR_TICKS;
    expect(yearOf(SEA_LEVEL_KING_TIDE_CM)).toBeGreaterThanOrEqual(15);
    expect(yearOf(SEA_LEVEL_KING_TIDE_CM)).toBeLessThanOrEqual(22);
    expect(yearOf(SEA_LEVEL_SURGE_CM)).toBeGreaterThanOrEqual(28);
    expect(yearOf(SEA_LEVEL_SURGE_CM)).toBeLessThanOrEqual(38);
  });

  it('small net carbon still moves the sea (not rounded away)', () => {
    const w = worldWith([['factory', 1]]);
    w.seaLevelCm = 40;
    for (let i = 0; i < 200; i++) stepSeaLevelTick(w, true);
    expect(w.seaLevelCm - 40).toBeCloseTo(200 * seaLevelDeltaPerTick(0.55), 3);
    expect(w.seaLevelCm).toBeGreaterThan(40.05);
  });

  it('falls when net is negative', () => {
    const w = worldWith([['botanical_conservatory', 4]]);
    w.seaLevelCm = 40;
    const rep = stepSeaLevelTick(w, true);
    expect(rep.netCarbonPerTick).toBeLessThan(0);
    expect(w.seaLevelCm).toBeLessThan(40);
    expect(rep.cmPerPaceYear).toBeLessThan(0);
    expect(rep.yearsToNextStage).toBeUndefined();
    expect(climateCauseLines(rep, w.chosenCivId).join(' ')).toContain('going back down');
  });

  it('says how many years remain until the next warning line', () => {
    const w = worldWith([['power_plant', 20]]);
    w.setPaceYearTicks(PACE_YEAR_TICKS);
    w.seaLevelCm = 40;
    const rep = stepSeaLevelTick(w, false);
    expect(rep.cmPerPaceYear).toBeCloseTo(seaLevelDeltaPerTick(rep.netCarbonPerTick) * PACE_YEAR_TICKS, 2);
    expect(rep.yearsToNextStage).toBe(Math.ceil(20 / (seaLevelDeltaPerTick(rep.netCarbonPerTick) * PACE_YEAR_TICKS)));
    expect(climateCauseLines(rep, w.chosenCivId).join(' ')).toContain(`about ${rep.yearsToNextStage} years until king tides`);
  });

  it('an old save at 150 cm loads at 30, once only', () => {
    const w = worldWith([]);
    w.seaLevelCm = 150;
    const old = JSON.parse(w.serialize());
    delete old.climatePace;
    const loaded = WorldState.deserialize(JSON.stringify(old));
    expect(loaded.seaLevelCm).toBe(SEA_LEVEL_OLD_SAVE_CAP_CM);
    expect(SEA_LEVEL_OLD_SAVE_CAP_CM).toBe(30);

    // the reloaded game is a new-pace game: what it reaches from here is kept
    loaded.seaLevelCm = 45;
    expect(WorldState.deserialize(loaded.serialize()).seaLevelCm).toBe(45);

    // an old save already below the cap keeps its level
    old.seaLevelCm = 12.5;
    expect(WorldState.deserialize(JSON.stringify(old)).seaLevelCm).toBe(12.5);

    // the snapshot path follows the same rule
    const snap = w.toSnapshot();
    delete snap.climatePace;
    const restored = cachedWorldFromKey('default', () => new WorldState());
    restored.restoreFromSnapshot(snap);
    expect(restored.seaLevelCm).toBe(SEA_LEVEL_OLD_SAVE_CAP_CM);
  });

  it('saving and loading a new-pace world keeps the level and then moves like the live one', () => {
    const w = worldWith([['power_plant', 6]]);
    w.seaLevelCm = 120.12345;
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.seaLevelCm).toBe(120.12345);
    const snapped = cachedWorldFromKey('default', () => new WorldState());
    snapped.restoreFromSnapshot(w.toSnapshot());
    expect(snapped.seaLevelCm).toBe(120.12345);
    for (let i = 0; i < 20; i++) {
      stepSeaLevelTick(w, true);
      stepSeaLevelTick(loaded, true);
    }
    expect(loaded.seaLevelCm).toBe(w.seaLevelCm);
  });
});

describe('Every realm counts for its own share of the sea', () => {
  /** The player on five coal plants (9 carbon a tick) beside rivals on forty each (72). */
  function dirtyRivals(): WorldState {
    const w = quietWorld();
    build(w, w.chosenCivId, 20, [['power_plant', 5]]);
    const rivals = w.civs.filter((c) => c.isAlive && c.id !== w.chosenCivId);
    expect(rivals.length).toBeGreaterThan(0);
    rivals.forEach((c, i) => build(w, c.id, 30 + i * 2, [['power_plant', 40]]));
    return w;
  }

  /** How far one tick moves a 40 cm sea. */
  function oneTick(w: WorldState): number {
    w.seaLevelCm = 40;
    stepSeaLevelTick(w, true);
    return w.seaLevelCm - 40;
  }

  it('cutting your own smoke slows the sea however dirty the rivals are', () => {
    const w = dirtyRivals();
    const realms = w.civs.filter((c) => c.isAlive && c.cities.length > 0).length;
    const before = oneTick(w);
    expect(before).toBeCloseTo((seaLevelDeltaPerTick(9) + (realms - 1) * SEA_RISE_MAX_CM_PER_TICK) / realms, 5);
    for (const t of w.tiles[20]) if (t.structure === 'power_plant') t.structure = 'none';
    const after = oneTick(w);
    expect(before - after).toBeCloseTo(seaLevelDeltaPerTick(9) / realms, 5);
  });

  it('a realm with no town, or a fallen one, has no say in the average', () => {
    const w = dirtyRivals();
    const rival = w.civs.find((c) => c.isAlive && c.id !== w.chosenCivId)!;
    for (const c of w.civs) if (c.id !== w.chosenCivId && c.id !== rival.id) c.isAlive = false;
    rival.cities = [];
    expect(oneTick(w)).toBeCloseTo(seaLevelDeltaPerTick(9), 5);
  });

  it('forecasts the years at the speed the sea really moves', () => {
    const w = dirtyRivals();
    const step = oneTick(w);
    w.seaLevelCm = 40;
    const rep = stepSeaLevelTick(w, false);
    expect(rep.cmPerPaceYear).toBeCloseTo(step * w.paceYearTicks, 2);
    expect(rep.yearsToNextStage).toBe(Math.ceil(20 / (step * w.paceYearTicks) - 1e-6));
  });
});

describe('what the climate panel says about the sea', () => {
  const panel = (w: WorldState, cm: number) => {
    w.seaLevelCm = cm;
    const rep = stepSeaLevelTick(w, false);
    return { rep, lines: climateCauseLines(rep, w.chosenCivId).join(' ') };
  };

  it('says falling, not steady, while clean sinks draw the sea down, and nothing of the sort at 0 cm', () => {
    const w = worldWith([['botanical_conservatory', 4]]);
    for (const cm of [12, 45, 70, 110]) {
      const { rep, lines } = panel(w, cm);
      expect(rep.summary, `${cm} cm`).toContain('falling');
      expect(rep.summary).not.toContain('steady');
      expect(lines).toContain('going back down');
    }
    const dry = panel(w, 0);
    expect(dry.rep.summary).toContain('steady');
    expect(dry.rep.summary).not.toContain('falling');
    expect(dry.lines).not.toContain('going back down');
    expect(dry.rep.cmPerPaceYear).toBe(0);
  });

  it('forecasts no flooding while Disasters are switched off, and takes it back when they return', () => {
    const w = worldWith([['power_plant', 20]]);
    w.setCrisisSettings({ disasters: false });
    for (const cm of [10, 45, 70, 110]) {
      const { rep, lines } = panel(w, cm);
      const text = `${rep.summary} ${lines}`;
      expect(text, `${cm} cm`).toContain('will not flood anything');
      expect(text).not.toMatch(/king tides flood|risk flooding|tide inundation|damage buildings|surge/i);
      expect(rep.surgeMultiplier).toBe(1);
    }
    panel(w, 45);
    w.setCrisisSettings({ disasters: true });
    expect(w.seaLevelReport!.summary).not.toContain('will not flood');
    expect(climateCauseLines(w.seaLevelReport!, w.chosenCivId).join(' ')).toContain('king tides flood');
  });
});

describe('an old save of the storm-surge scenario', () => {
  it('keeps up to the 65 cm it starts with, so the threat is still there', () => {
    const w = cachedWorldFromKey('default', () => new WorldState());
    w.startScenario('storm_surge_survival');
    expect(w.seaLevelCm).toBe(65);
    const old = JSON.parse(w.serialize());
    delete old.climatePace;
    expect(WorldState.deserialize(JSON.stringify(old)).seaLevelCm).toBe(65);
    old.seaLevelCm = 150;
    expect(WorldState.deserialize(JSON.stringify(old)).seaLevelCm).toBe(65);
    old.seaLevelCm = 41;
    expect(WorldState.deserialize(JSON.stringify(old)).seaLevelCm).toBe(41);
  });
});
